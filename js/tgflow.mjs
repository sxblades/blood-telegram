// Sign-in and the first features on top of tgclient.mjs. All TL is built and read in Blood
// (tg_req_*, tg_parse_*, tg_srp_*, tg_dialogs_text); this file only sequences the calls.
import { connect } from './tgclient.mjs';

const enc = new TextEncoder(), dec = new TextDecoder();
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };
const DC_NAMES = { 1: 'pluto', 2: 'venus', 3: 'aurora', 4: 'vesta', 5: 'flora' };
export const dcUrl = (dc, test = false) => `wss://${DC_NAMES[dc]}.web.telegram.org/${test ? 'apiws_test' : 'apiws'}`;

function build(core, fn, ...args) {
  const o = core.out(1 << 16);
  const n = fn(...args, ...o);
  if (n < 0) { core.release(); throw new Error('build failed'); }
  const v = core.get(o, n); core.release(); return v;
}
function text(core, fn, data) {
  const o = core.out(Math.max(1 << 16, data.length * 2));
  const n = fn(...core.put(data), ...o, ...core.errBuf);
  if (n < 0) { core.release(); throw new Error(core.errText()); }
  const v = dec.decode(core.get(o, n)); core.release(); return v;
}

export function initWrap(core, apiId, query) {
  const { e, put } = core;
  return build(core, (o0, o1) => e.tg_wrap_init(apiId, ...put(enc.encode('blood-telegram')), ...put(enc.encode('WebAssembly')), ...put(enc.encode('0.1')), ...put(enc.encode('en')), ...put(query), o0, o1));
}

/// Opens a session on `dc` (reusing a saved auth key when given) and sends the first request through initConnection.
export async function openDc({ core, WebSocket, dc, apiId, authKey = null, urlFor = dcUrl, extraPrime, onUpdate, log }) {
  const s = await connect({ core, WebSocket, url: urlFor(dc), dc, authKey, extraPrime, onUpdate, log });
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

export async function dialogs(core, s, limit = 20) {
  const res = await s.invoke(build(core, (a, b) => core.e.tg_req_get_dialogs(limit, a, b)));
  return text(core, core.e.tg_dialogs_text, res).split('\n').filter(Boolean).map((l) => {
    const [kind, id, accessHash, title, unread, last] = l.split('\t');
    return { kind, id: BigInt(id), accessHash: BigInt(accessHash), title, unread: Number(unread), last };
  });
}

/// kind: 'self' | 'user' | 'chat' | 'channel'
export async function sendText(core, s, { kind = 'self', id = 0n, accessHash = 0n }, message) {
  const k = { self: 0, user: 1, chat: 2, channel: 3 }[kind];
  const rid = new DataView(rnd(8).buffer).getBigInt64(0, true);
  const { e, put } = core;
  return s.invoke(build(core, (a, b) => e.tg_req_send_message(k, BigInt(id), BigInt(accessHash), ...put(enc.encode(message)), rid, a, b)));
}

const KIND = { self: 0, user: 1, chat: 2, channel: 3 };
const PREFIX = { user: 'u', chat: 'c', channel: 'h' };
export const peerKey = (d) => PREFIX[d.kind] + d.id;

function parseMedia(f) {
  if (!f) return null;
  const p = f.split('|');
  if (p[0] === 'photo') return { type: 'photo', dc: Number(p[1]), id: BigInt(p[2]), accessHash: BigInt(p[3]), fileReference: p[4], sizeType: p[5], w: Number(p[6]), h: Number(p[7]), bytes: Number(p[8]) };
  if (p[0] === 'doc') return { type: 'doc', kind: p[1], bytes: Number(p[2]), duration: Number(p[3]), mime: p[4], name: p.slice(5).join('|') };
  return { type: 'other', label: p[1] || 'media' };
}

function parseMessages(t) {
  return t.split('\n').filter(Boolean).map((l) => {
    const [, peer, id, out, date, from, fromName, media, ...rest] = l.split('\t');
    return { peer, id: Number(id), out: out === '1', date: Number(date), from, fromName, media: parseMedia(media), text: rest.join('\t') };
  });
}

/// Newest messages first.
export async function history(core, s, d, limit = 50, offsetId = 0) {
  const { e } = core;
  const res = await s.invoke(build(core, (a, b) => e.tg_req_get_history(KIND[d.kind], BigInt(d.id), BigInt(d.accessHash), limit, offsetId, a, b)));
  return parseMessages(text(core, e.tg_history_text, res));
}

/// Telegram's own service chat (777000), where login codes arrive. Incoming messages, newest first.
export const SERVICE_ID = 777000n;
export async function serviceMessages(core, s, list, limit = 5) {
  const d = list.find((x) => x.kind === 'user' && x.id === SERVICE_ID);
  if (!d) throw new Error('the Telegram service chat (777000) is not among your recent chats');
  return (await history(core, s, d, limit)).filter((m) => !m.out);
}
/// The login code in a service message, if it has one.
export const loginCode = (text) => (/\b(\d{5,6})\b/.exec(text) || [])[1] || null;

/// New messages inside an update pushed by the server (same shape as history()).
export function newMessages(core, data) {
  const o = core.out(Math.max(4096, data.length * 2));
  const n = core.e.tg_updates_text(...core.put(data), ...o);
  const t = n > 0 ? dec.decode(core.get(o, n)) : ''; core.release();
  return parseMessages(t);
}

// ---------- files ----------

const hexBytes = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
const FILE_CHUNK = 512 * 1024; // must divide 1 MiB

/// Downloads photos from whichever DC holds them. Another DC gets its own auth key, signed in with
/// auth.exportAuthorization / importAuthorization; keys can be kept with keys.get(dc) / keys.set(dc, bytes).
export function mediaLoader({ core, WebSocket, home, homeDc, apiId, urlFor, extraPrime, keys = null, log = () => {} }) {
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
  return {
    async photo(m) {
      const s = await conn(m.dc);
      const ref = hexBytes(m.fileReference), parts = [];
      for (let offset = 0; ; offset += FILE_CHUNK) {
        const req = build(core, (a, b) => core.e.tg_req_get_photo_file(m.id, m.accessHash, ...core.put(ref), ...core.put(enc.encode(m.sizeType)), BigInt(offset), FILE_CHUNK, a, b));
        const chunk = bytesOut(core, core.e.tg_file_bytes, await s.invoke(req));
        parts.push(chunk);
        if (chunk.length < FILE_CHUNK) break;
      }
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
      return all;
    },
    close() { for (const [dc, p] of conns) if (dc !== homeDc) p.then((s) => s.close(), () => {}); },
  };
}

function bytesOut(core, fn, data) {
  const o = core.out(data.length + 64);
  const n = fn(...core.put(data), ...o, ...core.errBuf);
  if (n < 0) { core.release(); throw new Error(core.errText()); }
  const v = core.get(o, n); core.release(); return v;
}
