// Sign-in and the first features on top of tgclient.mjs. All TL is built and read in Blood
// (tg_req_*, tg_parse_*, tg_srp_*, tg_*_json); this file only sequences the calls.
import { connect } from './tgclient.mjs';

const enc = new TextEncoder(), dec = new TextDecoder();
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };
const DC_NAMES = { 1: 'pluto', 2: 'venus', 3: 'aurora', 4: 'vesta', 5: 'flora' };
export const dcUrl = (dc, test = false) => `wss://${DC_NAMES[dc]}.web.telegram.org/${test ? 'apiws_test' : 'apiws'}`;

function build(core, fn, size = 1 << 16) {
  const o = core.out(size);
  const n = fn(...o);
  if (n < 0) { core.release(); throw new Error('build failed'); }
  const v = core.get(o, n); core.release(); return v;
}
export function text(core, fn, data) {
  const o = core.out(data.length * 6 + (1 << 16)); // JSON with hex file references runs longer than the TL
  const n = fn(...core.put(data), ...o, ...core.errBuf);
  if (n < 0) { core.release(); throw new Error(core.errText()); }
  const v = dec.decode(core.get(o, n)); core.release(); return v;
}

export function initWrap(core, apiId, query) {
  const { e, put } = core;
  return build(core, (o0, o1) => e.tg_wrap_init(apiId, ...put(enc.encode('blood-telegram')), ...put(enc.encode('WebAssembly')), ...put(enc.encode('0.1')), ...put(enc.encode('en')), ...put(query), o0, o1));
}

/// Opens a session on `dc` (reusing a saved auth key when given) and sends the first request through initConnection.
export async function openDc({ core, WebSocket, dc, apiId, authKey = null, urlFor = dcUrl, extraPrime, onUpdate, onClose, pingEvery, log }) {
  const s = await connect({ core, WebSocket, url: urlFor(dc), dc, authKey, extraPrime, onUpdate, onClose, pingEvery, log });
  const cfg = await s.invoke(initWrap(core, apiId, build(core, (a, b) => core.e.tg_req_get_config(a, b))));
  log?.(`initConnection ok on DC${dc} (config ${cfg.length} bytes)`);
  return { s, dc };
}

const migrateTo = (err) => { const m = /^(PHONE|USER|NETWORK)_MIGRATE_(\d+)$/.exec(err.message); return m ? Number(m[2]) : 0; };

/// Interactive sign-in. ask(kind) returns the phone, the code or the 2FA password, typed by the user.
export async function login({ core, WebSocket, apiId, apiHash, ask, dc = 2, urlFor, extraPrime, log = () => {} }) {
  const { e, put } = core;
  const phone = (await ask('phone')).replace(/[^\d+]/g, '');
  let conn = await openDc({ core, WebSocket, dc, apiId, urlFor, extraPrime, log });
  let sent;
  for (let hop = 0; ; hop++) {
    try { sent = text(core, e.tg_parse_sent_code, await conn.s.invoke(build(core, (a, b) => e.tg_req_send_code(...put(enc.encode(phone)), apiId, ...put(enc.encode(apiHash)), a, b)))); break; }
    catch (err) { const to = migrateTo(err); if (!to || hop > 2) throw err; log(`account lives on DC${to}, moving there`); conn.s.close(); conn = await openDc({ core, WebSocket, dc: to, apiId, urlFor, extraPrime, log }); }
  }
  if (sent === 'authorized') return { ...conn, user: 'already authorized' };
  const [, hash, how] = sent.split('\t');
  log(`code sent via ${how}`);
  const code = (await ask('code', how)).trim();
  let auth;
  try { auth = await conn.s.invoke(build(core, (a, b) => e.tg_req_sign_in(...put(enc.encode(phone)), ...put(enc.encode(hash)), ...put(enc.encode(code)), a, b))); }
  catch (err) {
    if (err.message !== 'SESSION_PASSWORD_NEEDED') throw err;
    const pw = await conn.s.invoke(build(core, (a, b) => e.tg_req_get_password(a, b)));
    const password = await ask('password');
    const o = core.out(2048);
    const n = e.tg_srp_check_password(...put(pw), ...put(enc.encode(password)), ...put(rnd(256)), ...o, ...core.errBuf);
    if (n < 0) { core.release(); throw new Error('2FA: ' + core.errText()); }
    const req = core.get(o, n); core.release();
    auth = await conn.s.invoke(req);
  }
  const who = text(core, e.tg_parse_authorization, auth);
  if (who === 'sign_up_required') throw new Error('this phone has no Telegram account');
  return { ...conn, user: who };
}

// ---------- chats and messages (JSON views from tgproto/view.blood) ----------

const KIND = { user: 1, chat: 2, channel: 3 };
const json = (core, fn, data) => JSON.parse(text(core, fn, data));
const putStr = (core, s) => core.put(enc.encode(s));
/// (kind, id, access_hash) for a peer object from the JSON views (or { is_self: true } for Saved Messages).
export const peerArgs = (p) => [p.is_self ? 0 : KIND[p.kind], BigInt(p.id || 0), BigInt(p.access_hash || 0)];
const i32s = (ids) => { const b = new Uint8Array(ids.length * 4); const v = new DataView(b.buffer); ids.forEach((x, i) => v.setInt32(i * 4, x, true)); return b; };
const randomId = () => new DataView(rnd(8).buffer).getBigInt64(0, true);

/// One page of chats: { me, count, dialogs, messages, peers }. offset: { date, id, peer } of the last chat shown.
export async function dialogs(core, s, { limit = 50, folder = 0, offset = null } = {}) {
  const o = offset ? [offset.date, offset.id, ...peerArgs(offset.peer)] : [0, 0, 255, 0n, 0n];
  return json(core, core.e.tg_dialogs_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_dialogs_page(folder, ...o, limit, a, b))));
}

/// { me, count, messages (newest first), peers }.
export async function history(core, s, peer, { limit = 50, offsetId = 0 } = {}) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_history(...peerArgs(peer), limit, offsetId, a, b))));
}

/// Saves the chat's draft on the server (empty text clears it), so other devices see it.
export async function saveDraft(core, s, peer, text, replyTo = 0) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_save_draft(...peerArgs(peer), ...putStr(core, text), replyTo, a, b), text.length * 3 + 256));
}
/// Pins a message (unpin: true takes it off). silent: no notification; oneSide: only for me in a private chat.
export async function pinMessage(core, s, peer, msgId, { unpin = false, silent = false, oneSide = false } = {}) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_pin_message(...peerArgs(peer), msgId, (unpin ? 1 : 0) | (silent ? 2 : 0) | (oneSide ? 4 : 0), a, b))));
}
/// The first messages at or after a unix time (for jumping to a date).
export async function historyFromDate(core, s, peer, date, limit = 1) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_history_from_date(...peerArgs(peer), Math.floor(date), limit, a, b))));
}

/// Live events in an Updates object (pushed, or returned by a send/edit/forward): { me, events, peers }.
export function events(core, data) {
  const o = core.out(Math.max(1 << 16, data.length * 4));
  const n = core.e.tg_updates_json(...core.put(data), ...o);
  const t = n > 0 ? dec.decode(core.get(o, n)) : '{"events":[],"peers":[]}'; core.release();
  return JSON.parse(t);
}

/// entities: [{ type, offset, length, url? }] in UTF-16 units, as Telegram counts them.
/// quote: { text, offset } — the part of the replied message to quote.
/// silent: the others get it without sound; noPreview: no link preview.
export async function sendText(core, s, peer, message, { replyTo = 0, entities = [], quote = null, replyPeer = null, silent = false, noPreview = false, sendAs = null } = {}) {
  const rid = randomId(), ents = entities.length ? JSON.stringify(entities) : '';
  const res = sendAs
    ? await s.invoke(build(core, (a, b) => core.e.tg_req_send_as(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, ents), (silent ? 1 : 0) | (noPreview ? 2 : 0), ...peerArgs(sendAs), a, b)))
    : replyPeer && replyTo
    ? await s.invoke(build(core, (a, b) => core.e.tg_req_send_reply_in(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, ents), ...peerArgs(replyPeer), a, b)))
    : quote?.text && replyTo
    ? await s.invoke(build(core, (a, b) => core.e.tg_req_send_quoted(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, ents), ...putStr(core, quote.text), quote.offset || 0, a, b)))
    : silent || noPreview
    ? await s.invoke(build(core, (a, b) => core.e.tg_req_send_opts(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, ents), (silent ? 1 : 0) | (noPreview ? 2 : 0), a, b)))
    : await s.invoke(build(core, (a, b) => core.e.tg_req_send_message2(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, ents), a, b)));
  return { randomId: rid, ...events(core, res) };
}

export async function editText(core, s, peer, id, message, entities = []) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_edit_message(...peerArgs(peer), id, ...putStr(core, message), ...putStr(core, entities.length ? JSON.stringify(entities) : ''), a, b))));
}

export async function deleteMessages(core, s, peer, ids, revoke = true) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_delete_messages(...peerArgs(peer), ...core.put(i32s(ids)), revoke ? 1 : 0, a, b)));
}

export async function readHistory(core, s, peer, maxId) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_read_history(...peerArgs(peer), maxId, a, b)));
}

/// dropAuthor: send as a copy, without "Forwarded from".
export async function forward(core, s, from, ids, to, { dropAuthor = false } = {}) {
  const r = new Uint8Array(ids.length * 8); crypto.getRandomValues(r);
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_forward2(...peerArgs(from), ...core.put(i32s(ids)), ...core.put(r), ...peerArgs(to), dropAuthor ? 1 : 0, a, b))));
}
/// {link} to a post in a channel or supergroup.
export async function messageLink(core, s, peer, msgId) {
  return json(core, core.e.tg_link_json, await s.invoke(build(core, (a, b) => core.e.tg_req_message_link(BigInt(peer.id), BigInt(peer.access_hash), msgId, a, b))));
}

/// Presses a bot's callback button: {message, alert, url}.
export async function botCallback(core, s, peer, msgId, dataHex) {
  const data = Uint8Array.from((dataHex || '').match(/../g) || [], (h) => parseInt(h, 16));
  return json(core, core.e.tg_callback_json, await s.invoke(build(core, (a, b) => core.e.tg_req_bot_callback(...peerArgs(peer), msgId, ...core.put(data), a, b), data.length + 256)));
}
/// Reactions the server offers: [{emoji, title, premium}].
export async function availableReactions(core, s) {
  return json(core, core.e.tg_reactions_json, await s.invoke(build(core, (a, b) => core.e.tg_req_available_reactions(a, b))));
}
/// An empty emoji takes your reaction off.
export async function react(core, s, peer, msgId, emoji) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_send_reaction(...peerArgs(peer), msgId, ...putStr(core, emoji), a, b)));
}

const ACTIONS = ['typing', 'cancel', 'voice', 'photo', 'file', 'sticker', 'video'];
/// What I'm doing in a chat, as the other side sees it: 'typing', 'voice', 'photo', 'file', 'sticker', 'video' or 'cancel'.
export async function chatAction(core, s, peer, what = 'typing') {
  await s.invoke(build(core, (a, b) => core.e.tg_req_set_action(...peerArgs(peer), Math.max(0, ACTIONS.indexOf(what)), a, b)));
}
export async function typing(core, s, peer, cancel = false) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_set_typing(...peerArgs(peer), cancel ? 1 : 0, a, b)));
}

/// Messages containing q in one chat, or in all chats when peer is null: same shape as history().
export async function search(core, s, peer, q, { limit = 50, offsetId = 0 } = {}) {
  const p = peer ? peerArgs(peer) : [255, 0n, 0n];
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_search(...p, ...putStr(core, q), limit, offsetId, a, b))));
}

/// Chats and people by name or username: { mine, results (peer keys), peers }.
export async function searchPeers(core, s, q, limit = 20) {
  return json(core, core.e.tg_found_json, await s.invoke(build(core, (a, b) => core.e.tg_req_contacts_search(...putStr(core, q), limit, a, b))));
}

/// Chat folders: [{ id, title, groups, broadcasts, ..., include, exclude, pinned (peer keys) }].
const peerRef = (p) => { const [kind, id, access_hash] = peerArgs(p); return { kind, id: String(id), access_hash: String(access_hash) }; };
/// Saves folder f ({id, title, emoticon, contacts, non_contacts, groups, broadcasts, bots, exclude_muted, exclude_read, exclude_archived, include, exclude, pinned}
/// with peers as objects); null deletes folder id.
export async function saveFilter(core, s, id, f) {
  const j = f ? JSON.stringify({ emoticon: '', contacts: false, non_contacts: false, groups: false, broadcasts: false, bots: false, exclude_muted: false, exclude_read: false, exclude_archived: false,
    ...f, id, include: (f.include || []).map(peerRef), exclude: (f.exclude || []).map(peerRef), pinned: (f.pinned || []).map(peerRef) }) : '';
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_filter(id, ...putStr(core, j), a, b), j.length * 3 + 1024));
}
/// Folders Telegram suggests: [{ filter (dialogFilters' shape), description }].
export async function suggestedFilters(core, s) {
  return json(core, core.e.tg_suggested_filters_json, await s.invoke(build(core, (a, b) => core.e.tg_req_suggested_filters(a, b))));
}
export async function dialogFilters(core, s) {
  return json(core, core.e.tg_filters_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_dialog_filters(a, b))));
}

/// Profile details (bio, common chats) of a user, or of yourself when peer is null.
export async function fullUser(core, s, peer = null) {
  const p = peer ? peerArgs(peer) : [0, 0n, 0n];
  return json(core, core.e.tg_user_full_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_full_user(...p, a, b))));
}

/// My birthday: day 0 removes it, year 0 leaves the year out.
export async function updateBirthday(core, s, day, month, year = 0) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_birthday(day, month, year, a, b)));
}
export async function updateProfile(core, s, first, last, about) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_profile(...putStr(core, first), ...putStr(core, last), ...putStr(core, about), a, b)));
}

/// Signed-in devices: [{ hash, current, device, platform, app, active, ip, country }].
export async function sessions(core, s) {
  return json(core, core.e.tg_authorizations_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_authorizations(a, b))));
}

export async function endSession(core, s, hash) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_reset_authorization(BigInt(hash), a, b)));
}

/// until: 0 unmutes, 2147483647 mutes for good.
export async function mute(core, s, peer, until) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_notify(...peerArgs(peer), until, a, b)));
}

/// Auto-delete for new messages in a chat, in seconds (0 turns it off).
export async function setAutoDelete(core, s, peer, period) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_set_ttl(...peerArgs(peer), period, a, b))));
}
/// Slow mode in a supergroup, in seconds between messages (0 turns it off).
export async function setSlowMode(core, s, peer, seconds) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_slow_mode(BigInt(peer.id), BigInt(peer.access_hash || 0), seconds, a, b))));
}
/// Signs out every other session of this account.
export async function endOtherSessions(core, s) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_reset_sessions(a, b)));
}
/// Default notifications for a kind of chat: scope 0 private chats, 1 groups, 2 channels.
export async function notifyScope(core, s, scope) {
  return json(core, core.e.tg_notify_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_notify_scope(scope, a, b))));
}
export async function setNotifyScope(core, s, scope, { muteUntil = 0, previews = true } = {}) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_set_notify_scope(scope, muteUntil, previews ? 1 : 0, a, b)));
}

const PART = 512 * 1024, BIG = 10 * 1024 * 1024;
/// Uploads bytes in 512 KB parts and sends them as a photo or a file. onProgress(done, total) after each part.
export async function sendFile(core, s, peer, bytes, { name = 'file', mime = 'application/octet-stream', asPhoto = false, caption = '', replyTo = 0, spoiler = false, onProgress = () => {} } = {}) {
  const fileId = randomId(), parts = Math.max(1, Math.ceil(bytes.length / PART)), big = bytes.length > BIG;
  for (let i = 0; i < parts; i++) {
    const chunk = bytes.subarray(i * PART, (i + 1) * PART);
    await s.invoke(build(core, (a, b) => core.e.tg_req_save_file_part(fileId, i, big ? parts : 0, ...core.put(chunk), a, b), chunk.length + 64));
    onProgress(i + 1, parts);
  }
  const rid = randomId();
  return { randomId: rid, ...events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_uploaded(...peerArgs(peer), fileId, parts, big ? 1 : 0,
    ...putStr(core, name), ...putStr(core, mime), (asPhoto ? 1 : 0) | (spoiler ? 2 : 0), ...putStr(core, caption), rid, replyTo, a, b)))) };
}

/// Replaces the photo or file of my message msgId with new bytes (caption as given).
export async function editMedia(core, s, peer, msgId, bytes, { name = 'file', mime = 'application/octet-stream', asPhoto = false, caption = '', onProgress = () => {} } = {}) {
  const fileId = randomId(), parts = Math.max(1, Math.ceil(bytes.length / PART)), big = bytes.length > BIG;
  for (let i = 0; i < parts; i++) {
    const chunk = bytes.subarray(i * PART, (i + 1) * PART);
    await s.invoke(build(core, (a, b) => core.e.tg_req_save_file_part(fileId, i, big ? parts : 0, ...core.put(chunk), a, b), chunk.length + 64));
    onProgress(i + 1, parts);
  }
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_edit_media(...peerArgs(peer), msgId, fileId, parts, big ? 1 : 0, ...putStr(core, name), ...putStr(core, mime), asPhoto ? 1 : 0, ...putStr(core, caption), a, b))));
}

/// Telegram's own service chat (777000), where login codes arrive. Incoming messages, newest first.
export async function serviceMessages(core, s) {
  const d = await dialogs(core, s, { limit: 100 });
  const peer = d.peers.find((p) => p.key === 'u777000');
  if (!peer) throw new Error('the Telegram service chat (777000) is not among your recent chats');
  return (await history(core, s, peer, { limit: 5 })).messages.filter((m) => !m.out);
}
/// The login code in a service message, if it has one.
export const loginCode = (text) => (/\b(\d{5,6})\b/.exec(text) || [])[1] || null;

// ---------- staying in sync ----------

/// { pts, qts, date } to catch up from after a disconnect.
export async function getState(core, s) {
  return json(core, core.e.tg_state_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_state(a, b))));
}

/// Everything missed since `state`, as one events object, and the new state. tooLong: reload the chat list instead.
export async function catchUp(core, s, state) {
  const all = { me: '', events: [], peers: [] };
  let st = { ...state };
  for (let i = 0; i < 20; i++) {
    const d = json(core, core.e.tg_difference_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_difference(st.pts, st.date, st.qts, a, b))));
    if (d.too_long) return { ...all, state: await getState(core, s), tooLong: true };
    all.events.push(...d.events); all.peers.push(...d.peers); all.me ||= d.me;
    if (d.pts) st = { pts: d.pts, qts: d.qts, date: d.date }; else if (d.date) st.date = d.date;
    if (d.done) break;
  }
  return { ...all, state: st, tooLong: false };
}

/// The newest pinned message of a chat, or null.
/// All pinned messages, newest first.
export async function pinnedAll(core, s, peer, limit = 100) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_pinned_n(...peerArgs(peer), limit, a, b)))).messages;
}
/// Unpins every message in the chat, repeating while the server says there is more.
export async function unpinAll(core, s, peer) {
  for (let i = 0; i < 20; i++) { const r = await s.invoke(build(core, (a, b) => core.e.tg_req_unpin_all(...peerArgs(peer), a, b))); if (core.e.tg_affected_offset(...core.put(r)) <= 0) { core.release(); break; } core.release(); }
}
/// {report_spam, add_contact, block_contact, share_contact, autoarchived}: the bar over a chat with someone new.
export async function peerSettings(core, s, peer) {
  return json(core, core.e.tg_peer_settings_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_peer_settings(...peerArgs(peer), a, b))));
}
export async function hidePeerSettings(core, s, peer) { await s.invoke(build(core, (a, b) => core.e.tg_req_hide_peer_settings(...peerArgs(peer), a, b))); }
export async function reportSpam(core, s, peer) { await s.invoke(build(core, (a, b) => core.e.tg_req_report_spam(...peerArgs(peer), a, b))); }
/// Saved Messages grouped by the chat each message came from: { dialogs: [{peer, top, pinned}], messages, peers }.
export async function savedDialogs(core, s, limit = 100) {
  return json(core, core.e.tg_saved_dialogs_json, await s.invoke(build(core, (a, b) => core.e.tg_req_saved_dialogs(limit, a, b))));
}
/// The saved messages that came from one chat, newest first (history's shape).
export async function savedHistory(core, s, peer, { limit = 50, offsetId = 0 } = {}) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_saved_history(...peerArgs(peer), offsetId, limit, a, b))));
}
export async function pinned(core, s, peer) {
  const r = json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_pinned(...peerArgs(peer), a, b))));
  return r.messages[0] || null;
}


// ---------- polls, contacts, groups, members, stickers, profile photo ----------

/// options: the chosen answers' option values (hex strings from the poll); none retracts the vote. Returns events.
export async function vote(core, s, peer, msgId, options) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_vote(...peerArgs(peer), msgId, ...putStr(core, options.join(',')), a, b))));
}

/// { keys (contact peer keys), peers }.
export async function contacts(core, s) {
  return json(core, core.e.tg_contacts_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_contacts(a, b))));
}

/// A new basic group with these users, or a channel / supergroup: { keys: [new chat key], peers }.
export async function createGroup(core, s, title, users) {
  const ids = new Uint8Array(users.length * 16); const v = new DataView(ids.buffer);
  users.forEach((u, i) => { v.setBigInt64(i * 16, BigInt(u.id), true); v.setBigInt64(i * 16 + 8, BigInt(u.access_hash || 0), true); });
  const res = await s.invoke(build(core, (a, b) => core.e.tg_req_create_group(...putStr(core, title), ...core.put(ids), a, b)));
  return createdOf(core, res);
}
export async function createChannel(core, s, title, about, broadcast) {
  return createdOf(core, await s.invoke(build(core, (a, b) => core.e.tg_req_create_channel(...putStr(core, title), ...putStr(core, about), broadcast ? 1 : 0, a, b))));
}
function createdOf(core, data) {
  const o = core.out(data.length * 6 + (1 << 16)); const n = core.e.tg_created_json(...core.put(data), ...o);
  const t = dec.decode(core.get(o, n)); core.release(); return JSON.parse(t);
}

/// A group's or channel's description and members: { about, count, keys (member keys, up to 200), peers }.
export async function fullChat(core, s, peer) {
  const r = json(core, core.e.tg_full_chat_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_full_chat(...peerArgs(peer), a, b))));
  if (peer.kind === 'channel' && (!peer.broadcast || peer.admin)) {
    const m = json(core, core.e.tg_participants_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_participants(BigInt(peer.id), BigInt(peer.access_hash), 0, 200, a, b))));
    r.keys = m.keys; r.roles = m.roles; r.rights = m.rights; r.ranks = m.ranks; r.peers.push(...m.peers); r.count = m.count || r.count;
  }
  return r;
}

/// Members of a supergroup or channel matching a name: { keys, roles, peers, count }.
export async function searchMembers(core, s, peer, q, limit = 50) {
  return json(core, core.e.tg_participants_json, await s.invoke(build(core, (a, b) => core.e.tg_req_search_participants(BigInt(peer.id), BigInt(peer.access_hash), ...putStr(core, q), limit, a, b))));
}

/// Who reacted to a message: { count, reactors: [{peer, emoji, date, my}], peers, next }; emoji narrows it to one reaction.
export async function reactors(core, s, peer, msgId, { emoji = '', offset = '', limit = 100 } = {}) {
  return json(core, core.e.tg_reactors_json, await s.invoke(build(core, (a, b) => core.e.tg_req_reactors(...peerArgs(peer), msgId, ...putStr(core, emoji), ...putStr(core, offset), limit, a, b))));
}

/// Who I can write as in a group: { keys, roles ('premium' where Premium is needed), peers }.
export async function sendAsList(core, s, peer) {
  return json(core, core.e.tg_send_as_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_send_as(...peerArgs(peer), a, b))));
}
export async function saveSendAs(core, s, peer, as) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_save_send_as(...peerArgs(peer), ...peerArgs(as), a, b)));
}

/// Installed sticker sets: [{ id, access_hash, title, count }]; stickerSet() adds { stickers }.
/// Recently sent stickers, newest first.
export async function recentStickers(core, s) {
  return json(core, core.e.tg_sticker_list_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_recent_stickers(a, b))));
}
export async function favedStickers(core, s) {
  return json(core, core.e.tg_sticker_list_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_faved_stickers(a, b))));
}
export async function faveSticker(core, s, doc, unfave = false) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_fave_sticker(BigInt(doc.id), BigInt(doc.access_hash), ...core.put(hexBytes(doc.file_reference)), unfave ? 1 : 0, a, b)));
}
export async function unsaveRecentSticker(core, s, doc) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_unsave_recent_sticker(BigInt(doc.id), BigInt(doc.access_hash), ...core.put(hexBytes(doc.file_reference)), a, b)));
}
export async function stickerSets(core, s) {
  return json(core, core.e.tg_sticker_sets_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_all_stickers(a, b))));
}
export async function stickerSet(core, s, set) {
  return json(core, core.e.tg_sticker_set_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_sticker_set(BigInt(set.id), BigInt(set.access_hash), a, b))));
}
/// A set by its short name (t.me/addstickers/NAME).
export async function stickerSetByName(core, s, name) {
  return json(core, core.e.tg_sticker_set_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_sticker_set_by_name(...putStr(core, name), a, b))));
}
/// Adds a sticker set to my stickers, or removes it with remove: true.
export async function installStickerSet(core, s, set, remove = false) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_install_sticker_set(BigInt(set.id), BigInt(set.access_hash), remove ? 1 : 0, a, b)));
}
/// Sticker sets by name: [{ id, access_hash, title, count, installed, short_name }].
export async function searchStickerSets(core, s, q) {
  return json(core, core.e.tg_found_sticker_sets_json, await s.invoke(build(core, (a, b) => core.e.tg_req_search_sticker_sets(...putStr(core, q), a, b))));
}
/// Sends a document the server already has, such as a sticker (doc: a media object from the views).
export async function sendDocument(core, s, peer, doc, { replyTo = 0 } = {}) {
  const rid = randomId();
  const res = await s.invoke(build(core, (a, b) => core.e.tg_req_send_document(...peerArgs(peer), BigInt(doc.id), BigInt(doc.access_hash), ...core.put(hexBytes(doc.file_reference)), rid, replyTo, a, b)));
  return { randomId: rid, ...events(core, res) };
}

/// Uploads a JPEG and makes it the profile picture.
export async function setProfilePhoto(core, s, bytes, onProgress = () => {}) {
  const fileId = randomId(), parts = Math.max(1, Math.ceil(bytes.length / PART));
  for (let i = 0; i < parts; i++) {
    const chunk = bytes.subarray(i * PART, (i + 1) * PART);
    await s.invoke(build(core, (a, b) => core.e.tg_req_save_file_part(fileId, i, 0, ...core.put(chunk), a, b), chunk.length + 64));
    onProgress(i + 1, parts);
  }
  await s.invoke(build(core, (a, b) => core.e.tg_req_upload_profile_photo(fileId, parts, ...putStr(core, 'avatar.jpg'), a, b)));
}


// ---------- chat list actions, saved GIFs, voice messages ----------

export async function pinChat(core, s, peer, pinned) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_toggle_pin(...peerArgs(peer), pinned ? 1 : 0, a, b)));
}
/// archived: true moves the chat to the archive, false brings it back.
export async function archiveChat(core, s, peer, archived) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_set_folder(...peerArgs(peer), archived ? 1 : 0, a, b)));
}
export async function markUnread(core, s, peer, unread) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_mark_unread(...peerArgs(peer), unread ? 1 : 0, a, b)));
}
/// Clears a chat's history and keeps the chat (revoke: for the other side too, or for all members in a supergroup I run).
export async function clearHistory(core, s, peer, { revoke = false, maxId = 0 } = {}) {
  for (let i = 0; i < 50; i++) {
    const res = await s.invoke(build(core, (a, b) => core.e.tg_req_clear_history(...peerArgs(peer), maxId, revoke ? 1 : 0, a, b)));
    if (peer.kind === 'channel') return;
    const off = core.e.tg_affected_offset(...core.put(res)); core.release();
    if (off <= 0) return;
  }
}
/// Topics on (or off) in a supergroup.
export async function setForum(core, s, peer, on) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_toggle_forum(BigInt(peer.id), BigInt(peer.access_hash || 0), on ? 1 : 0, a, b))));
}
/// Upgrades a basic group to a supergroup: { peer (the new supergroup), events }.
export async function upgradeGroup(core, s, peer) {
  const ev = events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_migrate_chat(BigInt(peer.id), a, b))));
  return { ...ev, peer: (ev.peers || []).find((p) => p.kind === 'channel') || null };
}
/// Deletes a group or channel I created, for all its members.
export async function deleteForAll(core, s, peer) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_delete_chat(...peerArgs(peer), a, b)));
}
/// Private chats: clears the history (for both sides when revoke). Groups and channels: leaves them.
export async function deleteChat(core, s, peer, revoke = false) {
  if (peer.kind === 'user') await s.invoke(build(core, (a, b) => core.e.tg_req_delete_history(...peerArgs(peer), revoke ? 1 : 0, a, b)));
  else await s.invoke(build(core, (a, b) => core.e.tg_req_leave(...peerArgs(peer), a, b)));
}
/// Saved GIFs: [media].
/// Stickers for one emoji, from my sets and popular ones: [media].
export async function stickersFor(core, s, emoji) {
  return json(core, core.e.tg_stickers_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_stickers(...putStr(core, emoji), a, b))));
}
export async function savedGifs(core, s) {
  return json(core, core.e.tg_gifs_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_saved_gifs(a, b))));
}
/// Saves a GIF (a media object from the views) to my GIFs, or removes it with unsave: true.
export async function saveGif(core, s, doc, unsave = false) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_save_gif(BigInt(doc.id), BigInt(doc.access_hash), ...core.put(hexBytes(doc.file_reference)), unsave ? 1 : 0, a, b)));
}
/// Uploads a recording and sends it as a voice message.
/// A new poll: { question, answers: [text], multiple, quiz, correct (index), public }.
export async function sendPoll(core, s, peer, { question, answers, multiple = false, quiz = false, correct = 0, public: pub = false }, { replyTo = 0 } = {}) {
  const rid = randomId(), list = answers.map((a) => a.replace(/\n/g, ' ')).join('\n');
  const flags = (multiple ? 1 : 0) | (quiz ? 2 : 0) | (pub ? 4 : 0);
  return { randomId: rid, ...events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_poll(...peerArgs(peer), ...putStr(core, question), ...putStr(core, list), flags, correct, rid, replyTo, a, b), (question.length + list.length) * 3 + 512))) };
}
/// Shares a point on the map.
export async function sendLocation(core, s, peer, lat, long, { replyTo = 0 } = {}) {
  const rid = randomId();
  return { randomId: rid, ...events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_geo(...peerArgs(peer), lat, long, rid, replyTo, a, b)))) };
}
/// Shares a contact card: { phone, first, last }.
export async function sendContact(core, s, peer, { phone, first, last = '' }, { replyTo = 0 } = {}) {
  const rid = randomId();
  return { randomId: rid, ...events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_contact(...peerArgs(peer), ...putStr(core, phone), ...putStr(core, first), ...putStr(core, last), rid, replyTo, a, b), 1024))) };
}
/// waveform: 5-bit packed samples (ui.packWave), or empty.
export async function sendVoice(core, s, peer, bytes, { mime = 'audio/ogg', duration = 0, replyTo = 0, waveform = new Uint8Array(0) } = {}) {
  const fileId = randomId(), parts = Math.max(1, Math.ceil(bytes.length / PART));
  for (let i = 0; i < parts; i++) {
    const chunk = bytes.subarray(i * PART, (i + 1) * PART);
    await s.invoke(build(core, (a, b) => core.e.tg_req_save_file_part(fileId, i, 0, ...core.put(chunk), a, b), chunk.length + 64));
  }
  const rid = randomId();
  return { randomId: rid, ...events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_voice(...peerArgs(peer), fileId, parts, ...putStr(core, mime), Math.round(duration), rid, replyTo, ...core.put(waveform), a, b)))) };
}


// ---------- privacy, blocked users, username, 2FA ----------

/// 0 phone number, 1 last seen, 2 profile photo, 3 forwards, 4 calls, 5 group invites, 6 bio, 7 voice messages.
export const PRIVACY = ['phone', 'lastSeen', 'photo', 'forwards', 'calls', 'invites', 'bio', 'voice'];
const userPairs = (peers) => {
  const users = (peers || []).filter((p) => p.kind === 'user');
  const b = new Uint8Array(users.length * 16), v = new DataView(b.buffer);
  users.forEach((p, i) => { v.setBigInt64(i * 16, BigInt(p.id), true); v.setBigInt64(i * 16 + 8, BigInt(p.access_hash || 0), true); });
  return b;
};
/// {value: 0 everybody | 1 contacts | 2 nobody, allow: [keys], deny: [keys], peers}
export async function privacy(core, s, key) {
  return json(core, core.e.tg_privacy_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_privacy(key, a, b))));
}
/// allow / deny: peers (only users are sent).
export async function setPrivacy(core, s, key, value, { allow = [], deny = [] } = {}) {
  const al = userPairs(allow), de = userPairs(deny);
  return json(core, core.e.tg_privacy_json, await s.invoke(build(core, (a, b) => core.e.tg_req_set_privacy(key, value, ...core.put(al), ...core.put(de), a, b), al.length + de.length + 256)));
}
export async function blocked(core, s, { offset = 0, limit = 100 } = {}) {
  return json(core, core.e.tg_blocked_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_blocked(offset, limit, a, b))));
}
export async function block(core, s, peer, on) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_block(...peerArgs(peer), on ? 1 : 0, a, b)));
}
/// true when the name is free (an invalid name throws USERNAME_INVALID).
export async function checkUsername(core, s, name) {
  const r = await s.invoke(build(core, (a, b) => core.e.tg_req_check_username(...putStr(core, name), a, b)));
  return new DataView(r.buffer, r.byteOffset, 4).getUint32(0, true) === 0x997275b5;
}
/// The same for a channel or supergroup's public link.
export async function checkChatUsername(core, s, peer, name) {
  const r = await s.invoke(build(core, (a, b) => core.e.tg_req_check_chat_username(BigInt(peer.id), BigInt(peer.access_hash || 0), ...putStr(core, name), a, b)));
  return new DataView(r.buffer, r.byteOffset, 4).getUint32(0, true) === 0x997275b5;
}
export async function setChatUsername(core, s, peer, name) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_chat_username(BigInt(peer.id), BigInt(peer.access_hash || 0), ...putStr(core, name), a, b)));
}
export async function setUsername(core, s, name) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_update_username(...putStr(core, name), a, b)));
}
/// {has_password, hint, has_recovery}
export async function passwordInfo(core, s) {
  return json(core, core.e.tg_password_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_password(a, b))));
}

/// Sets (no password yet), changes or, with next = '', removes the cloud password. `current` is the password set now.
export async function setPassword(core, s, current, next, hint = '') {
  const { e, put } = core;
  const pw = await s.invoke(build(core, (a, b) => e.tg_req_get_password(a, b)));
  const o = core.out(4096);
  const n = e.tg_req_set_password(...put(pw), ...put(enc.encode(current || '')), ...put(enc.encode(next || '')), ...put(enc.encode(hint || '')), ...put(rnd(256)), ...put(rnd(32)), ...o, ...core.errBuf);
  if (n < 0) { const m = core.errText(); core.release(); throw new Error(m); }
  const req = core.get(o, n); core.release();
  await s.invoke(req);
}

// ---------- group and channel admin ----------

export async function editTitle(core, s, peer, title) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_edit_title(...peerArgs(peer), ...putStr(core, title), a, b))));
}
export async function editAbout(core, s, peer, about) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_edit_about(...peerArgs(peer), ...putStr(core, about), a, b)));
}
/// {link, usage}
export async function inviteLink(core, s, peer) {
  return json(core, core.e.tg_invite_json, await s.invoke(build(core, (a, b) => core.e.tg_req_export_invite(...peerArgs(peer), a, b))));
}
/// My invite links in a chat: { count, invites: [{ link, title, usage, usage_limit, expire_date, request_needed, requested, revoked, permanent }] }.
export async function invites(core, s, peer, { revoked = false, limit = 50 } = {}) {
  return json(core, core.e.tg_invites_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_invites(...peerArgs(peer), revoked ? 1 : 0, limit, a, b))));
}
/// A new invite link: { title, expire (unix time), limit (people), requestNeeded (admins approve each join) }.
export async function newInvite(core, s, peer, { title = '', expire = 0, limit = 0, requestNeeded = false } = {}) {
  return json(core, core.e.tg_invite_json, await s.invoke(build(core, (a, b) => core.e.tg_req_new_invite(...peerArgs(peer), ...putStr(core, title), expire, limit, requestNeeded ? 1 : 0, a, b))));
}
export async function revokeInvite(core, s, peer, link) {
  return json(core, core.e.tg_edited_invite_json, await s.invoke(build(core, (a, b) => core.e.tg_req_revoke_invite(...peerArgs(peer), ...putStr(core, link), a, b))));
}
/// Deletes a revoked link.
export async function deleteInvite(core, s, peer, link) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_delete_invite(...peerArgs(peer), ...putStr(core, link), a, b)));
}
/// People asking to join: { count, requests: [{ key, date, about }], peers }.
export async function joinRequests(core, s, peer, limit = 50) {
  return json(core, core.e.tg_requests_json, await s.invoke(build(core, (a, b) => core.e.tg_req_join_requests(...peerArgs(peer), limit, a, b))));
}
export async function answerJoin(core, s, peer, user, approved) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_answer_join(...peerArgs(peer), BigInt(user.id), BigInt(user.access_hash || 0), approved ? 1 : 0, a, b))));
}
/// Basic groups take one user per request.
export async function addMembers(core, s, peer, users) {
  const list = peer.kind === 'channel' ? [users] : users.map((u) => [u]);
  for (const part of list) {
    const pairs = userPairs(part);
    await s.invoke(build(core, (a, b) => core.e.tg_req_add_members(...peerArgs(peer), ...core.put(pairs), a, b), pairs.length + 128));
  }
}
/// Shared media of a chat, newest first: what = 'media' | 'files' | 'links' | 'voice' | 'music' | 'gifs'.
export async function sharedMedia(core, s, peer, what, { offsetId = 0, limit = 60 } = {}) {
  const n = ['media', 'files', 'links', 'voice', 'music', 'gifs'].indexOf(what);
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_shared_media(...peerArgs(peer), Math.max(0, n), offsetId, limit, a, b))));
}
/// Search in one chat (or all chats with peer null) for text within one kind of media:
/// what is '' (any message), 'media', 'files', 'links', 'voice', 'music' or 'gifs'.
export async function searchIn(core, s, peer, q, what = '', { offsetId = 0, limit = 30 } = {}) {
  const n = ['media', 'files', 'links', 'voice', 'music', 'gifs'].indexOf(what), p = peer ? peerArgs(peer) : [255, 0n, 0n];
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_search_in(...p, ...putStr(core, q), n < 0 ? 255 : n, offsetId, limit, a, b))));
}
/// A channel post's discussion: { messages: [the post's copy in the group], peers, count (unread) }.
export async function discussion(core, s, peer, msgId) {
  return json(core, core.e.tg_discussion_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_discussion(...peerArgs(peer), msgId, a, b))));
}
/// The comments under a post (newest first), as history() returns them.
export async function comments(core, s, peer, msgId, { offsetId = 0, limit = 50 } = {}) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_replies(...peerArgs(peer), msgId, offsetId, limit, a, b))));
}
/// A forum's topics, newest activity first: { topics: [{ id, title, icon_color, top_message, unread, closed, pinned }], messages (their newest), peers }.
export async function topics(core, s, peer, { limit = 50 } = {}) {
  return json(core, core.e.tg_topics_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_topics(BigInt(peer.id), BigInt(peer.access_hash || 0), limit, a, b))));
}
/// The messages of one topic (newest first), as history() returns them.
export const topicHistory = (core, s, peer, topicId, opts) => comments(core, s, peer, topicId, opts);
export async function createTopic(core, s, peer, title) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_create_topic(BigInt(peer.id), BigInt(peer.access_hash || 0), ...putStr(core, title), randomId(), a, b))));
}
/// Archive and read-time settings: { archive_mute, keep_unmuted, keep_folders, hide_read_marks, raw }.
/// raw is the server's answer, kept so a change sends every other setting back as it was.
export async function globalPrivacy(core, s) {
  const raw = await s.invoke(build(core, (a, b) => core.e.tg_req_get_global_privacy(a, b)));
  return { ...json(core, core.e.tg_global_privacy_json, raw), raw };
}
const GP_BITS = { archive_mute: 1, keep_unmuted: 2, keep_folders: 4, hide_read_marks: 8 };
/// Changes some of them, e.g. setGlobalPrivacy(core, s, cur, { keep_unmuted: true }); returns the new settings.
export async function setGlobalPrivacy(core, s, cur, change) {
  let mask = 0, values = 0;
  for (const [k, v] of Object.entries(change)) { mask |= GP_BITS[k]; if (v) values |= GP_BITS[k]; }
  const o = core.out(cur.raw.length + 256);
  const n = core.e.tg_req_set_global_privacy(...core.put(cur.raw), mask, values, ...o, ...core.errBuf);
  if (n < 0) { core.release(); throw new Error(core.errText()); }
  const q = core.get(o, n); core.release();
  const raw = await s.invoke(q);
  return { ...json(core, core.e.tg_global_privacy_json, raw), raw };
}
/// Renames a topic (title) and/or closes or reopens it (closed: true / false).
export async function editTopic(core, s, peer, topicId, { title = '', closed = null } = {}) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_edit_topic(BigInt(peer.id), BigInt(peer.access_hash || 0), topicId, ...putStr(core, title), closed === null ? -1 : closed ? 1 : 0, a, b))));
}
export async function pinTopic(core, s, peer, topicId, pinned) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_pin_topic(BigInt(peer.id), BigInt(peer.access_hash || 0), topicId, pinned ? 1 : 0, a, b))));
}
/// Deletes a topic and its messages (sent again while the server says there is more).
export async function deleteTopic(core, s, peer, topicId) {
  for (let i = 0; i < 50; i++) {
    const res = await s.invoke(build(core, (a, b) => core.e.tg_req_delete_topic(BigInt(peer.id), BigInt(peer.access_hash || 0), topicId, a, b)));
    const off = core.e.tg_affected_offset(...core.put(res)); core.release();
    if (off <= 0) return;
  }
}
/// The unread messages that mention me in a chat, oldest first.
export async function unreadMentions(core, s, peer, limit = 20) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_unread_mentions(...peerArgs(peer), limit, a, b))));
}
/// Marks messages as seen, which clears their mentions.
export async function readContents(core, s, peer, ids) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_read_contents(...peerArgs(peer), ...core.put(i32s(ids)), a, b)));
}
/// A username to its chat or person: { results: [key], peers } (USERNAME_NOT_OCCUPIED when nobody has it).
export async function resolveUsername(core, s, name) {
  return json(core, core.e.tg_resolved_json, await s.invoke(build(core, (a, b) => core.e.tg_req_resolve_username(...putStr(core, name), a, b))));
}
/// Results of an inline bot for a query typed as "@bot query": { query_id, next_offset, gallery, results: [{ id, type, title, description, text, media }] }.
export async function inlineResults(core, s, bot, peer, query, offset = '') {
  return json(core, core.e.tg_inline_json, await s.invoke(build(core, (a, b) => core.e.tg_req_inline_results(BigInt(bot.id), BigInt(bot.access_hash || 0), ...peerArgs(peer), ...putStr(core, query), ...putStr(core, offset), a, b))));
}
/// Sends the inline result the person picked.
export async function sendInline(core, s, peer, queryId, resultId, { replyTo = 0 } = {}) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_send_inline(...peerArgs(peer), randomId(), BigInt(queryId), ...putStr(core, resultId), replyTo, a, b))));
}
/// Joins a public channel or supergroup.
export async function join(core, s, peer) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_join(BigInt(peer.id), BigInt(peer.access_hash || 0), a, b))));
}
/// My messages in a chat with reactions I haven't seen, oldest first.
export async function unreadReactions(core, s, peer, limit = 20) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_unread_reactions(...peerArgs(peer), limit, a, b))));
}
export async function readReactions(core, s, peer) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_read_reactions(...peerArgs(peer), a, b)));
}
/// Messages in a chat from one sender, with or without words.
export async function searchFrom(core, s, peer, from, q = '', { limit = 50 } = {}) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_search_from(...peerArgs(peer), ...putStr(core, q), ...peerArgs(from), limit, a, b))));
}
/// Messages of a chat by id, as history() returns them (for fresh file references).
export async function getMessages(core, s, peer, ids) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_messages(...peerArgs(peer), ...core.put(i32s(ids)), a, b))));
}
/// Who read my message in a small group: [{peer, date}].
export async function readBy(core, s, peer, msgId) {
  return json(core, core.e.tg_read_by_json, await s.invoke(build(core, (a, b) => core.e.tg_req_read_participants(...peerArgs(peer), msgId, a, b))));
}
export async function setAdmin(core, s, peer, user, admin) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_edit_admin(...peerArgs(peer), BigInt(user.id), BigInt(user.access_hash || 0), admin ? 1 : 0, a, b)));
}
/// Admin rights in a channel or supergroup: bits as in members().rights (0 dismisses), and an optional title.
export const RIGHTS = { changeInfo: 1, post: 2, editPosts: 4, deleteMsgs: 8, banUsers: 16, inviteUsers: 32, pinMsgs: 64, addAdmins: 128, anonymous: 256, manageCalls: 512, manageTopics: 1024 };
export async function setAdminRights(core, s, peer, user, bits, rank = '') {
  await s.invoke(build(core, (a, b) => core.e.tg_req_edit_admin_rights(BigInt(peer.id), BigInt(peer.access_hash || 0), BigInt(user.id), BigInt(user.access_hash || 0), bits, ...putStr(core, rank), a, b)));
}
/// A group's default permissions: bits (as peer.banned) are what members may not do.
export const BANNED = { text: 1, media: 2, stickers: 4, links: 8, polls: 16, addMembers: 32, pin: 64, changeInfo: 128, topics: 256 };
export async function setPermissions(core, s, peer, bits) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_set_default_banned(...peerArgs(peer), bits, a, b))));
}
/// Closes my poll (or quiz); returns the edit as events.
export async function stopPoll(core, s, peer, msgId, pollId) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_stop_poll(...peerArgs(peer), msgId, BigInt(pollId), a, b))));
}
/// Who voted in a poll with public votes: { count, votes: [{ key, options, date }], peers }.
export async function pollVotes(core, s, peer, msgId, limit = 50) {
  return json(core, core.e.tg_votes_json, await s.invoke(build(core, (a, b) => core.e.tg_req_poll_votes(...peerArgs(peer), msgId, limit, a, b))));
}
/// Recent actions of admins in a channel or supergroup, newest first: { events: [{ id, date, user, kind, a, b }], peers }.
export async function adminLog(core, s, peer, { q = '', maxId = 0n, limit = 50 } = {}) {
  return json(core, core.e.tg_admin_log_json, await s.invoke(build(core, (a, b) => core.e.tg_req_admin_log(BigInt(peer.id), BigInt(peer.access_hash || 0), ...putStr(core, q), BigInt(maxId), limit, a, b))));
}
/// Supergroups that can be my channel's discussion group: { keys, peers }.
export async function groupsForDiscussion(core, s) {
  return json(core, core.e.tg_chats_json, await s.invoke(build(core, (a, b) => core.e.tg_req_groups_for_discussion(a, b))));
}
/// Links a discussion group to my channel (group null unlinks).
export async function setDiscussion(core, s, channel, group) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_set_discussion(BigInt(channel.id), BigInt(channel.access_hash || 0), BigInt(group?.id || 0), BigInt(group?.access_hash || 0), a, b)));
}
/// Reactions allowed in a group or channel: mode 0 all, 1 only `list`, 2 none.
export async function setReactions(core, s, peer, mode, list = []) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_set_reactions(...peerArgs(peer), mode, ...putStr(core, list.join('\n')), a, b))));
}
/// Turns saving and forwarding off (on = true) or back on, in a group or channel.
export async function setNoForwards(core, s, peer, on) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_toggle_noforwards(...peerArgs(peer), on ? 1 : 0, a, b))));
}
/// A channel's posts signed with the author's name.
export async function setSignatures(core, s, peer, on) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_toggle_signatures(BigInt(peer.id), BigInt(peer.access_hash || 0), on ? 1 : 0, a, b))));
}
/// A supergroup's history hidden from new members (hidden = true) or shown.
export async function setPrehistoryHidden(core, s, peer, hidden) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_toggle_prehistory(BigInt(peer.id), BigInt(peer.access_hash || 0), hidden ? 1 : 0, a, b))));
}
/// What one supergroup member may not do: bits as BANNED, plus 512 to ban outright; 0 lifts it all. until: unix time, 0 forever.
export async function restrictMember(core, s, peer, user, bits, until = 0) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_restrict(BigInt(peer.id), BigInt(peer.access_hash || 0), BigInt(user.id), BigInt(user.access_hash || 0), bits, until, a, b))));
}
/// Removed members of a supergroup or channel: { keys, roles ('banned'), rights, peers }.
export async function bannedMembers(core, s, peer, limit = 100) {
  return json(core, core.e.tg_participants_json, await s.invoke(build(core, (a, b) => core.e.tg_req_banned_list(BigInt(peer.id), BigInt(peer.access_hash || 0), limit, a, b))));
}
export async function removeMember(core, s, peer, user) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_remove_member(...peerArgs(peer), BigInt(user.id), BigInt(user.access_hash || 0), a, b)));
}


// ---------- scheduled messages ----------

/// at: unix time when the server sends it.
export async function sendScheduled(core, s, peer, message, at, { replyTo = 0, entities = [] } = {}) {
  const rid = randomId();
  const res = await s.invoke(build(core, (a, b) => core.e.tg_req_send_scheduled(...peerArgs(peer), ...putStr(core, message), rid, replyTo, ...putStr(core, entities.length ? JSON.stringify(entities) : ''), Math.floor(at), a, b)));
  return { randomId: rid, ...events(core, res) };
}
/// Messages waiting to be sent, like history().
export async function scheduled(core, s, peer) {
  return json(core, core.e.tg_history_json, await s.invoke(build(core, (a, b) => core.e.tg_req_get_scheduled(...peerArgs(peer), a, b))));
}
export async function sendScheduledNow(core, s, peer, ids) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_scheduled_action(...peerArgs(peer), ...core.put(i32s(ids)), 1, a, b))));
}
export async function deleteScheduled(core, s, peer, ids) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_scheduled_action(...peerArgs(peer), ...core.put(i32s(ids)), 0, a, b)));
}


// ---------- adding and deleting contacts ----------

/// {keys: ['u…'] or [] when nobody uses the number, peers}
export async function addContact(core, s, phone, first, last = '') {
  return json(core, core.e.tg_imported_json, await s.invoke(build(core, (a, b) => core.e.tg_req_import_contact(...putStr(core, phone), ...putStr(core, first), ...putStr(core, last), a, b))));
}
/// Adds a user to my contacts by name (or renames a contact); share: they see my phone number.
export async function saveContact(core, s, user, first, last = '', { share = false } = {}) {
  return events(core, await s.invoke(build(core, (a, b) => core.e.tg_req_add_contact_user(BigInt(user.id), BigInt(user.access_hash || 0), ...putStr(core, first), ...putStr(core, last), ...putStr(core, user.phone || ''), share ? 1 : 0, a, b))));
}
export async function deleteContact(core, s, user) {
  await s.invoke(build(core, (a, b) => core.e.tg_req_delete_contact(BigInt(user.id), BigInt(user.access_hash || 0), a, b)));
}

// ---------- files ----------

const hexBytes = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
const FILE_CHUNK = 512 * 1024; // must divide 1 MiB

/// Downloads files from whichever DC holds them. Another DC gets its own auth key, signed in with
/// auth.exportAuthorization / importAuthorization; keys can be kept with keys.get(dc) / keys.set(dc, bytes).
/// refresh(media) -> a newer copy of that media (from the message), used once when a file reference expired.
export function mediaLoader({ core, WebSocket, home, homeDc, apiId, urlFor, extraPrime, keys = null, log = () => {}, refresh = null }) {
  const conns = new Map([[homeDc, Promise.resolve(home)]]);
  const connect = async (dc) => {
    const saved = keys?.get(dc);
    if (saved) {
      try { return (await openDc({ core, WebSocket, dc, apiId, authKey: saved, urlFor, extraPrime, log })).s; }
      catch (err) { log(`saved key for DC${dc} failed (${err.message}), signing in again`); }
    }
    const exported = await home.invoke(build(core, (a, b) => core.e.tg_req_export_authorization(dc, a, b)));
    const { s } = await openDc({ core, WebSocket, dc, apiId, urlFor, extraPrime, log });
    await s.invoke(bytesOut(core, core.e.tg_req_import_from_exported, exported));
    keys?.set(dc, s.authKey);
    log(`signed in on DC${dc} for files`);
    return s;
  };
  const conn = (dc) => { if (!conns.has(dc)) { const p = connect(dc); conns.set(dc, p); p.catch(() => conns.delete(dc)); } return conns.get(dc); };
  async function fetchAll(dc, req, size = 0) {
    let s = await conn(dc);
    const parts = [];
    for (let offset = 0; ; offset += FILE_CHUNK) {
      let res;
      try { res = await s.invoke(req(BigInt(offset))); }
      catch (err) { const m = /^FILE_MIGRATE_(\d+)$/.exec(err.message); if (!m) throw err; dc = Number(m[1]); s = await conn(dc); res = await s.invoke(req(BigInt(offset))); }
      const chunk = bytesOut(core, core.e.tg_file_bytes, res);
      parts.push(chunk);
      if (chunk.length < FILE_CHUNK || (size && offset + chunk.length >= size)) break;
    }
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    return all;
  }
  const str = (x) => core.put(enc.encode(x));
  // A file reference expires after a while; the message read again carries a new one.
  const fresh = async (m, f) => {
    try { return await f(); } catch (err) {
      if (!/FILE_REFERENCE_(EXPIRED|INVALID)/.test(err.message) || !refresh) throw err;
      const n = await refresh(m); if (!n?.file_reference || n.file_reference === m.file_reference) throw err;
      m.file_reference = n.file_reference; log('file reference renewed');
      return f();
    }
  };
  return {
    photo: (m) => fresh(m, () => fetchAll(m.dc, (off) => build(core, (a, b) => core.e.tg_req_get_photo_file(BigInt(m.id), BigInt(m.access_hash), ...core.put(hexBytes(m.file_reference)), ...str(m.size_type), off, FILE_CHUNK, a, b)))),
    document: (m, thumb = '') => fresh(m, () => fetchAll(m.dc, (off) => build(core, (a, b) => core.e.tg_req_get_document(BigInt(m.id), BigInt(m.access_hash), ...core.put(hexBytes(m.file_reference)), ...str(thumb), off, FILE_CHUNK, a, b)), thumb ? 0 : m.bytes)),
    peerPhoto: (p) => fetchAll(p.photo_dc, (off) => build(core, (a, b) => core.e.tg_req_get_peer_photo(...peerArgs(p), BigInt(p.photo), off, FILE_CHUNK, a, b))),
    close() { for (const [dc, p] of conns) if (dc !== homeDc) p.then((s) => s.close(), () => {}); },
  };
}

function bytesOut(core, fn, data) {
  const o = core.out(data.length + 64);
  const n = fn(...core.put(data), ...o, ...core.errBuf);
  if (n < 0) { core.release(); throw new Error(core.errText()); }
  const v = core.get(o, n); core.release(); return v;
}
