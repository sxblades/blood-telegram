// Telegram-style web client. Every MTProto step and every TL object goes through tgproto.wasm (Blood);
// this file draws, keeps the session in localStorage and owns the WebSocket.
import { loadCore } from '../js/tgclient.mjs';
import * as tg from '../js/tgflow.mjs';
import * as ui from './ui.mjs';
import * as lottie from './lottie.mjs';
const { t, esc } = ui;

const KEY = 'blood-telegram:session', API = 'blood-telegram:api', MEDIA = 'blood-telegram:media-keys', PREFS = 'blood-telegram:prefs';
/// The other signed-in accounts (up to 2 more, as in Telegram): [{ session, media, name }]; the active one is KEY.
/// Privacy rows in Telegram's order: phone, last seen, photo, bio, date of birth, forwards, calls, invites.
const PV_KEYS = [0, 1, 2, 6, 8, 3, 4, 5];
const ACCTS = 'blood-telegram:accounts', MAX_ACCOUNTS = 3, PASSCODE = 'blood-telegram:passcode';
const others = () => JSON.parse(localStorage.getItem(ACCTS) || '[]');
const setOthers = (list) => list.length ? localStorage.setItem(ACCTS, JSON.stringify(list)) : localStorage.removeItem(ACCTS);
const $ = (id) => document.getElementById(id);
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
const ACCENTS = ['#3390ec', '#dc143c', '#4fae4e', '#e17076', '#a695e7', '#f5a623', '#14a3a3'];

// Test seam: js/check_app.mjs sets this to run the page against FakeDC. Unset in a real browser.
const T = globalThis.__bloodTest || {};
const WS = T.WebSocket || globalThis.WebSocket;
const net = { urlFor: T.urlFor, extraPrime: T.extraPrime };

let core, s, media, session;
const prefs = { theme: 'blood', accent: '#dc143c', fs: 15, lang: 'ru', enter: true, notify: false, sound: true, previews: true, suggestStickers: true, loopStickers: true,
  // Automatic download per kind of chat (u private, g groups, c channels): photos, and GIFs with video previews.
  auto: { u: { photo: true, video: true }, g: { photo: true, video: true }, c: { photo: true, video: true } }, autoplayGif: true,
  ...JSON.parse(localStorage.getItem(PREFS) || '{}') };
// Settings saved before the Blood look came back get it once; a theme picked after that is kept.
if (!prefs.design) { prefs.theme = 'blood'; prefs.accent = '#dc143c'; prefs.design = 2; }
const st = {
  me: '', peers: new Map(), dialogs: new Map(), privacy: {}, sched: {}, syncedDraft: {}, scopes: [0, 1, 2].map(() => ({ mute_until: 0, previews: true })), folderCount: { 1: 0 }, more: { 0: true, 1: true },
  folder: 0, filters: [], filter: 0, open: null, msgs: new Map(), atBottom: true, reply: null, edit: null,
  typing: new Map(), avatars: new Map(), lastTyping: 0,
};

// ---------- preferences ----------
const BACKGROUNDS = { '': '', mint: 'linear-gradient(135deg, #dbeedc, #a8d5ba)', sky: 'linear-gradient(135deg, #cfe4f7, #8fb8e8)', peach: 'linear-gradient(135deg, #fde2cf, #f5a98b)', lilac: 'linear-gradient(135deg, #e6dcf5, #b39ddb)', night: 'linear-gradient(135deg, #1d2b3a, #0b1118)' };
function renderEmoji() {
  const grid = $('emoji-grid'), recent = (prefs.recentEmoji || []).filter((e) => e);
  grid.innerHTML = (recent.length ? `<div class="set-title">${t('recent')}</div>${recent.map((e) => `<button>${e}</button>`).join('')}<div class="set-title">${t('allEmoji')}</div>` : '') + ui.EMOJI.map((e) => `<button>${e}</button>`).join('');
  for (const b of grid.querySelectorAll('button')) b.onclick = () => {
    const ta = $('text'), i = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, i) + b.textContent + ta.value.slice(ta.selectionEnd ?? i); ta.focus(); grow(); updateSendButton();
    prefs.recentEmoji = [b.textContent, ...(prefs.recentEmoji || []).filter((x) => x !== b.textContent)].slice(0, 24); localStorage.setItem(PREFS, JSON.stringify(prefs));
  };
}
/// Power saving: an animation setting is on unless it was switched off, or the battery is low and that mode is on.
const animOn = (key) => prefs[key] !== false && !st.lowPower;
function watchBattery() {
  globalThis.navigator?.getBattery?.().then((b) => {
    const upd = () => { const low = prefs.powerLow !== false && !b.charging && b.level <= 0.15; if (low !== !!st.lowPower) { st.lowPower = low; applyPrefs(); } };
    b.addEventListener?.('levelchange', upd); b.addEventListener?.('chargingchange', upd); upd();
  }).catch(() => {});
}
function savePrefs() { localStorage.setItem(PREFS, JSON.stringify(prefs)); applyPrefs(); }
function applyPrefs() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = prefs.theme === 'blood' ? 'blood' : dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--accent', prefs.accent);
  document.documentElement.style.setProperty('--fs', prefs.fs + 'px');
  document.documentElement.toggleAttribute('data-noanim', !animOn('anim'));
  document.documentElement.toggleAttribute('data-nofx', !animOn('bgEffects'));
  const rs = document.documentElement.style;
  if (prefs.bgColor) rs.setProperty('--chat-bg', prefs.bgColor); else rs.removeProperty('--chat-bg');
  if (BACKGROUNDS[prefs.bg]) rs.setProperty('--chat-grad', BACKGROUNDS[prefs.bg]); else rs.removeProperty('--chat-grad');
  document.documentElement.lang = prefs.lang;
  ui.setLang(prefs.lang);
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  $('search').placeholder = t('search'); $('text').placeholder = t('message'); $('chat-search-q').placeholder = t('search');
}

// ---------- boot and sign-in ----------
// ---------- passcode lock ----------
/// A local passcode that hides the app until it is typed: { salt, hash (PBKDF2-SHA256, hex), auto (minutes idle, 0 = only on open) }.
const passcode = () => JSON.parse(localStorage.getItem(PASSCODE) || 'null');
async function passHash(code, salt) {
  const c = globalThis.crypto.subtle, key = await c.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await c.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: 100000 }, key, 256)));
}
async function setPasscode(code, auto = 0) {
  const salt = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  localStorage.setItem(PASSCODE, JSON.stringify({ salt, hash: await passHash(code, salt), auto }));
}
/// Shows the lock screen and resolves once the right passcode is typed.
function lockApp() {
  const pc = passcode(); if (!pc) return Promise.resolve();
  st.locked = true; closePopups(); $('lock').hidden = false; $('lock-err').textContent = ''; const f = $('lock-form'); f.elements.code.value = ''; f.elements.code.focus();
  return new Promise((ok) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (await passHash(f.elements.code.value, pc.salt) !== pc.hash) { $('lock-err').textContent = t('passcodeWrong'); f.elements.code.value = ''; return; }
      $('lock').hidden = true; st.locked = false; st.lastActive = Date.now(); ok();
    };
  });
}
function watchIdle() {
  st.lastActive = Date.now();
  for (const ev of ['keydown', 'mousedown', 'mousemove', 'touchstart']) document.addEventListener(ev, () => { st.lastActive = Date.now(); }, { passive: true });
  clearInterval(st.idleTimer);
  st.idleTimer = setInterval(idleTick, T.idleCheck ?? 15000);
}
function idleTick() { const pc = passcode(); if (pc?.auto && !st.locked && Date.now() - st.lastActive > pc.auto * 60000) lockApp(); }

async function boot() {
  applyPrefs(); watchBattery();
  if (passcode()) await lockApp();
  watchIdle();
  core = T.core ? await T.core() : await loadCore(await (await fetch('../tgproto.wasm')).arrayBuffer());
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved) return start(saved).catch((err) => { console.error(err); showLogin('Saved session failed: ' + err.message); });
  showLogin();
}

function showLogin(msg = '') {
  $('main').hidden = true; $('login').hidden = false;
  const log = (m) => { $('login-log').textContent += m + '\n'; };
  if (msg) log(msg);
  // Adding an account: a way back to the ones already signed in.
  const lb = $('login-back'); lb.hidden = !others().length;
  lb.onclick = () => { const list = others(), back = list.pop(); if (!back) return; setOthers(list); localStorage.setItem(KEY, JSON.stringify(back.session)); localStorage.setItem(MEDIA, JSON.stringify(back.media || {})); location.reload(); };
  const api = JSON.parse(localStorage.getItem(API) || 'null');
  const fApi = $('f-api'), fAsk = $('f-ask');
  fApi.hidden = false; $('import').hidden = false; fAsk.hidden = true;
  if (api) { fApi.elements.apiId.value = api.apiId; fApi.elements.apiHash.value = api.apiHash; }
  $('import-file').value = '';
  $('import-file').onchange = async () => {
    const f = $('import-file').files[0]; if (!f) return;
    try {
      const saved = parseSession(await readText(f));
      fApi.hidden = true; $('import').hidden = true;
      log(t('importing', saved.dc));
      localStorage.setItem(KEY, JSON.stringify(saved)); localStorage.removeItem(MEDIA);
      await start(saved);
    } catch (err) { localStorage.removeItem(KEY); log(t('importFailed') + ': ' + err.message); fApi.hidden = false; $('import').hidden = false; }
  };
  fApi.onsubmit = async (ev) => {
    ev.preventDefault();
    const apiId = Number(fApi.elements.apiId.value.trim()), apiHash = fApi.elements.apiHash.value.trim();
    localStorage.setItem(API, JSON.stringify({ apiId, apiHash }));
    fApi.hidden = true; $('import').hidden = true;
    const labels = { phone: t('askPhone'), code: t('askCode'), password: t('askPassword') };
    const ask = (kind, how) => new Promise((ok) => {
      fAsk.hidden = false; $('ask-label').firstElementChild.textContent = labels[kind] + (how ? ` (${t('sentVia', how)})` : '');
      fAsk.elements.v.type = kind === 'password' ? 'password' : 'text'; fAsk.elements.v.value = ''; fAsk.elements.v.focus();
      fAsk.onsubmit = (e2) => { e2.preventDefault(); fAsk.hidden = true; ok(fAsk.elements.v.value); };
    });
    try {
      const r = await tg.login({ core, WebSocket: WS, ...net, apiId, apiHash, ask, log });
      const saved = { dc: r.dc, apiId, authKey: hex(r.s.authKey) };
      localStorage.setItem(KEY, JSON.stringify(saved)); localStorage.removeItem(MEDIA);
      log(t('signedInAs') + ' ' + r.user.split('\t').slice(2, 4).join(' '));
      r.s.close();
      await start(saved);
    } catch (err) { log(t('error') + ': ' + err.message); fApi.hidden = false; $('import').hidden = false; }
  };
}

// session.json written by js/tg.mjs login: { dc, apiId, authKey: 512 hex digits }.
function parseSession(text) {
  let v; try { v = JSON.parse(text); } catch { throw new Error('not a JSON file'); }
  if (!v || !Number.isInteger(v.dc) || v.dc < 1 || v.dc > 5) throw new Error('no valid "dc" (1 to 5)');
  if (!Number.isInteger(v.apiId) || v.apiId <= 0) throw new Error('no valid "apiId"');
  if (typeof v.authKey !== 'string' || !/^[0-9a-f]{512}$/i.test(v.authKey)) throw new Error('no valid "authKey" (256 bytes in hex)');
  return { dc: v.dc, apiId: v.apiId, authKey: v.authKey.toLowerCase() };
}
const readText = (f) => f.text ? f.text() : new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsText(f); });

async function start(saved) {
  session = saved;
  await connectHome();
  $('login').hidden = true; $('main').hidden = false;
  wire();
  const t0 = performance.now();
  await loadScopes();
  await loadDialogs(0);
  $('stat').textContent = `${st.dialogs.size} chats · ${(performance.now() - t0).toFixed(0)} ms · Blood/WASM`;
  // Remember whose session this is, for the account list; the same account added twice stays once.
  const myName = peer(st.me)?.name || '';
  if (myName && session.name !== myName) { session.name = myName; localStorage.setItem(KEY, JSON.stringify(session)); }
  const dup = others().filter((a) => a.session.authKey !== session.authKey && a.session.uid !== st.me);
  if (dup.length !== others().length) setOthers(dup);
  if (session.uid !== st.me) { session.uid = st.me; localStorage.setItem(KEY, JSON.stringify(session)); }
  renderAccounts();
  loadDialogs(1).catch(() => {});
  tg.dialogFilters(core, s).then((f) => { st.filters = f; renderFolders(); }).catch(() => {});
  st.sync = await tg.getState(core, s).catch(() => null);
  clearInterval(st.syncTimer);
  st.syncTimer = setInterval(() => { if (!s.closed) tg.getState(core, s).then((x) => { st.sync = x; }).catch(() => {}); }, 300000);
}

// ---------- connection ----------
async function connectHome() {
  const saved = session;
  const { s: sess } = await tg.openDc({ core, WebSocket: WS, ...net, dc: saved.dc, apiId: saved.apiId, authKey: unhex(saved.authKey), onUpdate, onClose: onLost, pingEvery: T.pingEvery ?? 30000, log: (m) => console.log(m) });
  s = sess;
  const stored = () => JSON.parse(localStorage.getItem(MEDIA) || '{}');
  const keys = { get: (dc) => stored()[dc] && unhex(stored()[dc]), set: (dc, k) => localStorage.setItem(MEDIA, JSON.stringify({ ...stored(), [dc]: hex(k) })) };
  media?.close();
  media = tg.mediaLoader({ core, WebSocket: WS, ...net, home: s, homeDc: saved.dc, apiId: saved.apiId, keys, log: (m) => console.log(m), refresh: refreshMedia });
}
function onLost(why) {
  if (st.loggingOut) return;
  console.log('connection lost:', why);
  $('conn').hidden = false;
  reconnect();
}
async function reconnect() {
  if (st.reconnecting) return; st.reconnecting = true;
  let delay = T.reconnectDelay ?? 1000;
  for (;;) {
    try {
      await connectHome();
      if (st.sync) {
        const d = await tg.catchUp(core, s, st.sync);
        st.sync = d.state;
        if (d.tooLong) { await loadDialogs(0); if (st.open) { cache(st.open).loaded = false; openChat(st.open); } } else applyEvents(d, true);
      }
      $('conn').hidden = true; st.reconnecting = false;
      return;
    } catch (err) {
      console.log('reconnect failed:', err.message);
      await new Promise((ok) => setTimeout(ok, delay)); delay = Math.min(delay * 2, 30000);
    }
  }
}

function logout() {
  st.loggingOut = true; localStorage.removeItem(KEY); localStorage.removeItem(MEDIA);
  // With other accounts signed in, the next one opens instead of the sign-in screen.
  const list = others(), next = list.shift();
  if (next) { setOthers(list); localStorage.setItem(KEY, JSON.stringify(next.session)); localStorage.setItem(MEDIA, JSON.stringify(next.media || {})); }
  media?.close(); s?.close(); location.reload();
}
/// The accounts at the top of the menu: this one, the others to switch to, and Add account.
/// The menu's Lock button shows only with a passcode set.
function renderLockButton() { const b = $('menu').querySelector('[data-act="lock"]'); if (b) b.hidden = !passcode(); }
function renderAccounts() {
  renderLockButton();
  const box = $('menu-accounts'); if (!box) return;
  const list = others();
  box.innerHTML = `<button class="acct on" data-acct="me">${avatar(st.me)}<span>${esc(peer(st.me)?.name || '')}</span><span class="tick">✓</span></button>`
    + list.map((a, i) => `<button class="acct" data-acct="${i}"><span class="avatar sm" style="background:${ui.avatarColor(Number(String(a.session.uid || '').slice(1)) || i)}">${esc(ui.initials(a.session.name || '?'))}</span><span>${esc(a.session.name || t('account'))}</span></button>`).join('')
    + (list.length + 1 < MAX_ACCOUNTS ? `<button class="acct" data-acct="add"><span class="avatar sm">＋</span><span>${t('addAccount')}</span></button>` : '') + '<hr>';
  fillAvatars(box);
  for (const b of box.querySelectorAll('[data-acct]')) b.onclick = () => { closePopups(); const v = b.dataset.acct; if (v === 'add') addAccount(); else if (v !== 'me') switchAccount(Number(v)); };
}
function stash() { return { session, media: JSON.parse(localStorage.getItem(MEDIA) || '{}') }; }
function switchAccount(i) {
  const list = others(), target = list[i]; if (!target) return;
  list.splice(i, 1); list.push(stash()); setOthers(list);
  localStorage.setItem(KEY, JSON.stringify(target.session)); localStorage.setItem(MEDIA, JSON.stringify(target.media || {}));
  st.loggingOut = true; media?.close(); s?.close(); location.reload();
}
function addAccount() {
  const list = others(); if (list.length + 1 >= MAX_ACCOUNTS) { toast(t('accountsMax')); return; }
  list.push(stash()); setOthers(list);
  localStorage.removeItem(KEY); localStorage.removeItem(MEDIA);
  st.loggingOut = true; media?.close(); s?.close(); location.reload();
}

// ---------- data ----------
const peer = (k) => st.peers.get(k);
function addPeers(list = []) { for (const p of list) { const old = st.peers.get(p.key); st.peers.set(p.key, old && !p.access_hash ? { ...old, ...p, access_hash: old.access_hash } : p); if (p.is_self) st.me = p.key; } }
const nameOf = (k) => k === st.me ? t('saved') : (peer(k)?.name || k);
const isGroup = (k) => k[0] === 'c' || (k[0] === 'h' && !peer(k)?.broadcast);
/// A closed forum topic: only admins write there.
const topicClosed = (k) => !!(st.topic && st.open === k && !peer(k)?.admin && st.topics?.[k]?.topics.find((x) => x.id === st.topic)?.closed);
/// The group's permissions don't let members write (admins still can).
const textBanned = (k) => !!(k && k[0] !== 'u' && !peer(k)?.admin && (peer(k)?.banned || 0) & 1);
const canWrite = (k) => !(k[0] === 'h' && (peer(k)?.broadcast || peer(k)?.left)) && !topicClosed(k) && !textBanned(k);
function cache(k) { if (!st.msgs.has(k)) st.msgs.set(k, { byId: new Map(), all: false }); return st.msgs.get(k); }

/// The message that holds this media, read again from the server; its media has a fresh file reference.
async function refreshMedia(md) {
  for (const [k, c] of st.msgs) for (const m of c.byId.values()) {
    if (m.media !== md && !(m.media?.id && m.media.id === md.id)) continue;
    const res = await tg.getMessages(core, s, peer(k) || { is_self: true }, [m.id]);
    const n = res.messages.find((x) => x.id === m.id)?.media;
    return n || null;
  }
  return null;
}

// ---------- archive and read-time settings ----------
async function gp() { return st.gp ||= await tg.globalPrivacy(core, s); }
/// Wires a checkbox to one of the global privacy settings, saved on change.
async function gpSwitch(box, key) {
  if (!box) return;
  try { box.checked = !!(await gp())[key]; box.disabled = false; } catch (err) { toast(err.message); return; }
  box.onchange = async () => {
    box.disabled = true;
    try { st.gp = await tg.setGlobalPrivacy(core, s, await gp(), { [key]: box.checked }); box.checked = !!st.gp[key]; }
    catch (err) { box.checked = !box.checked; toast(err.message); }
    box.disabled = false;
  };
}
/// The archive's settings: what happens to archived chats that get new messages.
function archiveSettings() {
  const sheet = modal(`<h3>${t('archiveSettings')}</h3>
    <div class="sect"><h4>${t('unmutedChats')}</h4><label class="item"><span class="k">${t('keepUnmuted')}<small>${t('keepUnmutedNote')}</small></span><input type="checkbox" class="switch" id="gp-unmuted" disabled></label></div>
    <div class="sect"><h4>${t('folderChats')}</h4><label class="item"><span class="k">${t('keepFolders')}<small>${t('keepFoldersNote')}</small></span><input type="checkbox" class="switch" id="gp-folders" disabled></label></div>
    <div class="sect"><h4>${t('newChatsUnknown')}</h4><label class="item"><span class="k">${t('archiveMuteNew')}</span><input type="checkbox" class="switch" id="gp-archive2" disabled></label></div>
    <div class="actions"><button data-x="ok">${t('done')}</button></div>`);
  gpSwitch(sheet.querySelector('#gp-unmuted'), 'keep_unmuted');
  gpSwitch(sheet.querySelector('#gp-folders'), 'keep_folders');
  gpSwitch(sheet.querySelector('#gp-archive2'), 'archive_mute');
  sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; };
}

// ---------- notification defaults ----------
/// 0 private chats, 1 groups, 2 channels: a chat without its own setting follows its kind's default.
const scopeOf = (k) => k[0] === 'u' ? 0 : peer(k)?.broadcast ? 2 : 1;
function effMuted(d) {
  const until = d.mute_set ? d.mute_until : st.scopes[scopeOf(d.peer)].mute_until;
  return until > Date.now() / 1000;
}
async function loadScopes() {
  await Promise.all([0, 1, 2].map((i) => tg.notifyScope(core, s, i).then((v) => { st.scopes[i] = v; }).catch(() => {})));
}
async function setScope(i, patch) {
  const v = { ...st.scopes[i], ...patch };
  await tg.setNotifyScope(core, s, i, { muteUntil: v.mute_until, previews: v.previews });
  st.scopes[i] = v;
  for (const d of st.dialogs.values()) d.muted = effMuted(d);
  renderChats(); if (st.open) updateMuteButton();
}

async function loadDialogs(folder, more = false) {
  const list = [...st.dialogs.values()].filter((d) => d.folder === folder);
  let offset = null;
  if (more && list.length) { const last = list.sort(byDate).at(-1); offset = { date: last.top?.date || 0, id: last.top_message, peer: peer(last.peer) }; }
  const res = await tg.dialogs(core, s, { limit: 50, folder, offset });
  addPeers(res.peers); st.me ||= res.me;
  for (const m of res.messages) cache(m.peer).byId.set(m.id, m);
  for (const d of res.dialogs) {
    const top = res.messages.find((m) => m.peer === d.peer && m.id === d.top_message);
    st.dialogs.set(d.peer, { ...d, folder, top, muted: effMuted(d) });
    // A draft written on another device shows here too, unless this browser has its own.
    if (d.draft) { st.syncedDraft[d.peer] = d.draft; if (!(d.peer in drafts()) && d.peer !== st.open) saveDraft(d.peer, d.draft, false); }
  }
  st.folderCount[folder] = Math.max(res.count, [...st.dialogs.values()].filter((d) => d.folder === folder).length);
  st.more[folder] = res.dialogs.length === 50;
  renderChats();
}
const DRAFTS = 'blood-telegram:drafts';
const drafts = () => JSON.parse(localStorage.getItem(DRAFTS) || '{}');
function saveDraft(k, text, sync = true) {
  const d = drafts(); if (text.trim()) d[k] = text; else delete d[k]; localStorage.setItem(DRAFTS, JSON.stringify(d));
  // Keep the server's copy in step, so other devices see the same draft.
  const now = text.trim() ? text : '';
  if (sync && s && (st.syncedDraft[k] || '') !== now && (now || st.syncedDraft[k])) {
    st.syncedDraft[k] = now;
    tg.saveDraft(core, s, peer(k) || { is_self: true }, now).catch(() => {});
  }
}
const byDate = (a, b) => (b.pinned - a.pinned) || ((b.top?.date || 0) - (a.top?.date || 0));

// ---------- avatars ----------
function avatar(k, cls = '') {
  const p = peer(k);
  if (k === st.me) return `<div class="avatar saved ${cls}">🔖</div>`;
  const url = p?.photo ? st.avatars.get(k + ':' + p.photo) : null;
  const dot = p?.status === 'online' && cls !== 'big' ? '<i class="dot"></i>' : '';
  const inner = typeof url === 'string' ? `<img src="${url}" alt="">` : esc(ui.initials(p?.name || '?'));
  return `<div class="avatar ${cls}" data-av="${esc(k)}" style="background:${ui.avatarColor(p?.id || k.slice(1))}">${inner}${dot}</div>`;
}
function fillAvatars(root) {
  for (const el of root.querySelectorAll('[data-av]')) {
    const k = el.dataset.av, p = peer(k);
    if (!p?.photo || !media) continue;
    const id = k + ':' + p.photo;
    if (!st.avatars.has(id)) {
      st.avatars.set(id, media.peerPhoto(p).then((b) => { const url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); st.avatars.set(id, url);
        for (const e of document.querySelectorAll(`[data-av="${CSS.escape ? CSS.escape(k) : k}"]`)) { const dot = e.querySelector('.dot'); e.innerHTML = `<img src="${url}" alt="">`; if (dot) e.append(dot); }
      }).catch(() => st.avatars.set(id, 'failed')));
    }
  }
}

// ---------- chat list ----------
function renderFolders() {
  const el = $('folders');
  if (!st.filters.length || st.folder === 1) { el.innerHTML = ''; return; }
  const tabs = [{ id: 0, title: t('all') }, ...st.filters];
  el.innerHTML = tabs.map((f) => {
    const n = [...st.dialogs.values()].filter((d) => d.folder === 0 && inFilter(d, f.id) && d.unread && !d.muted).length;
    return `<button data-f="${f.id}" class="${st.filter === f.id ? 'on' : ''}">${esc(f.title)}${n ? `<span class="n">${n}</span>` : ''}</button>`;
  }).join('');
  for (const b of el.children) {
    b.onclick = () => { st.filter = Number(b.dataset.f); renderFolders(); renderChats(); };
    b.oncontextmenu = (e) => { e.preventDefault(); folderMenu(e, (d) => d.folder === 0 && inFilter(d, Number(b.dataset.f)), Number(b.dataset.f)); };
  }
}
/// Right-click on a folder tab (or the archive's ⋯): mark every chat in it read, or edit the folder.
function folderMenu(e, pick, fid = 0) {
  const ctx = $('ctx');
  ctx.innerHTML = `<button data-a="readAll">✓ ${t('markAllRead')}</button>${fid ? `<button data-a="editFolder">✎ ${t('editFolder')}</button>` : ''}`;
  ctx.hidden = false; ctx.style.left = Math.max(0, (e.clientX || 10)) + 'px'; ctx.style.top = Math.max(0, (e.clientY || 10)) + 'px';
  ctx.querySelector('[data-a="readAll"]').onclick = () => { closePopups(); markAllRead(pick); };
  const ed = ctx.querySelector('[data-a="editFolder"]');
  if (ed) ed.onclick = () => { closePopups(); st.editFilter = structuredClone(st.filters.find((f) => f.id === fid)); for (const w of ['include', 'exclude', 'pinned']) st.editFilter[w] = st.editFilter[w].map((k) => k === 'self' ? st.me : k); showSettings('folder'); };
}
async function markAllRead(pick) {
  const list = [...st.dialogs.entries()].filter(([, d]) => pick(d) && (d.unread || d.mentions || d.unread_mark));
  for (const [k, d] of list) {
    try { await tg.readHistory(core, s, peer(k) || { is_self: true }, d.top_message); d.unread = 0; d.mentions = 0; d.unread_mark = false; } catch (err) { toast(err.message); break; }
  }
  renderChats(); renderFolders();
}
function inFilter(d, id) {
  if (!id) return true;
  const f = st.filters.find((x) => x.id === id); if (!f) return true;
  const k = d.peer, key = (x) => x === 'self' ? st.me : x;
  if (f.exclude.map(key).includes(k)) return false;
  if (f.include.map(key).includes(k) || f.pinned.map(key).includes(k)) return true;
  if (f.exclude_muted && d.muted) return false;
  if (f.exclude_read && !d.unread) return false;
  const p = peer(k);
  if (k[0] === 'u') return p?.bot ? f.bots : (f.contacts || f.non_contacts);
  if (k[0] === 'h' && p?.broadcast) return f.broadcasts;
  return f.groups;
}
function chatRow(d) {
  const k = d.peer, p = peer(k), top = d.top, typing = st.typing.has(k);
  const from = top && !top.service && (top.out ? (k === st.me ? '' : t('you')) : isGroup(k) ? (peer(top.from)?.name || '').split(' ')[0] : '');
  const draft = st.open !== k && drafts()[k];
  const sub = typing ? `<span class="mention">${actionText(st.typing.get(k))}</span>` : draft ? `<span class="draft">${t('draft')}: </span>${esc(draft.replace(/\s+/g, ' '))}` : (from ? `<span class="from">${esc(from)}: </span>` : '') + esc(ui.previewText(top).replace(/\s+/g, ' '));
  const checks = top?.out && k !== st.me ? (top.id <= d.read_outbox_max_id ? '✓✓ ' : '✓ ') : '';
  const badge = d.unread || d.mentions || d.reactions_unread ? `<span class="badges">${d.reactions_unread ? '<span class="badge react">❤</span>' : ''}${d.mentions ? '<span class="badge at">@</span>' : ''}${d.unread ? `<span class="badge ${d.muted ? 'muted' : ''}">${d.unread}</span>` : ''}</span>` : d.pinned ? '<span class="badge pin">📌</span>' : '<span></span>';
  return `<li class="row ${st.open === k ? 'on' : ''}" data-k="${esc(k)}">${avatar(k)}
    <span class="name">${esc(nameOf(k))}${p?.verified ? '<span class="verified">✔</span>' : ''}${d.muted ? '<span class="ico">🔇</span>' : ''}</span>
    <span class="time">${checks}${top ? ui.listTime(top.date) : ''}</span><span class="sub">${sub}</span>${badge}</li>`;
}
function renderChats() {
  const list = [...st.dialogs.values()].filter((d) => d.folder === st.folder && (st.folder === 1 || inFilter(d, st.filter))).sort(byDate);
  let html = '';
  if (st.folder === 0 && st.filter === 0 && st.folderCount[1]) {
    const arch = [...st.dialogs.values()].filter((d) => d.folder === 1);
    html += `<li class="row archive" data-k="archive"><div class="avatar">🗄</div><span class="name">${t('archive')}</span><span></span><span class="sub">${esc(arch.map((d) => nameOf(d.peer)).join(', '))}</span><span></span></li>`;
  }
  html += list.map(chatRow).join('');
  const el = $('chats'); el.innerHTML = html;
  for (const li of el.children) {
    li.onclick = () => li.dataset.k === 'archive' ? showArchive(true) : openChat(li.dataset.k);
    if (li.dataset.k !== 'archive') li.oncontextmenu = (e) => { e.preventDefault(); chatCtx(li.dataset.k, e.clientX, e.clientY); };
  }
  fillAvatars(el);
  renderFolders();
  const total = [...st.dialogs.values()].filter((d) => !d.muted).reduce((n, d) => n + d.unread, 0);
  document.title = (total ? `(${total}) ` : '') + 'Telegram on Blood';
}
function showArchive(on) { st.folder = on ? 1 : 0; $('archive-bar').hidden = !on; renderChats(); renderFolders(); }

// ---------- opening a chat ----------
async function openChat(k, { around = 0, topic = 0, saved = '' } = {}) {
  closePopups();
  st.savedPeer = k === st.me ? saved || null : null;
  if (st.open !== k) st.unreadFrom = 0;
  st.topic = topic || null;
  if (peer(k)?.forum && !st.topic) return showTopics(k);
  if (st.open && st.open !== k && !st.edit) saveDraft(st.open, $('text').value);
  if (st.open !== k) { $('text').value = drafts()[k] || ''; grow(); }
  $('pinned').hidden = true; $('sched-btn').hidden = true;
  loadScheduled(k);
  loadPinned(k);
  loadPeerBar(k);
  loadSendAs(k);
  st.open = k; st.reply = null; st.replyPeer = null; st.edit = null; st.selected = null; showBar(); $('select-bar').hidden = true; $('msgs').classList.remove('selecting');
  $('main').classList.add('open');
  $('empty').hidden = true; $('chat-head').hidden = false; $('msgs-wrap').hidden = false;
  $('chat-search').hidden = true;
  $('composer').hidden = !canWrite(k); $('readonly').hidden = canWrite(k); $('bot-start').hidden = true;
  renderHead(); renderChats(); updateMuteButton();
  const c = cache(k);
  if (around) c.byId.clear();
  $('saved-chats-btn').hidden = k !== st.me;
  if (st.savedPeer) {
    // One chat inside Saved Messages: only what was saved from it.
    $('msgs').innerHTML = `<li class="service">${t('loading')}</li>`;
    const sp = st.savedPeer, res = await tg.savedHistory(core, s, peer(sp) || { is_self: true }, { limit: 100 });
    addPeers(res.peers);
    if (st.open !== k || st.savedPeer !== sp) return;
    for (const m of res.messages) c.byId.set(m.id, m);
    $('composer').hidden = sp !== st.me; $('readonly').hidden = true;
    renderHead(); renderMessages(true);
    return;
  }
  if (st.topic) {
    $('msgs').innerHTML = `<li class="service">${t('loading')}</li>`;
    const res = await tg.topicHistory(core, s, peer(k), st.topic, { limit: 50 });
    addPeers(res.peers);
    if (st.open !== k) return;
    for (const m of res.messages) c.byId.set(m.id, m);
    (c.topicAll ||= {})[st.topic] = res.messages.length < 50;
    renderHead(); renderMessages(true); markRead();
    if (canWrite(k)) $('text').focus();
    return;
  }
  if (!c.loaded || around) {
    $('msgs').innerHTML = `<li class="service">${t('loading')}</li>`;
    const res = await tg.history(core, s, peer(k) || { is_self: k === st.me }, { limit: 50, offsetId: around ? around + 25 : 0 });
    addPeers(res.peers);
    if (st.open !== k) return;
    for (const m of res.messages) c.byId.set(m.id, m);
    c.all = res.messages.length < 50; c.detached = !!around; c.loaded = true;
  }
  // "Unread messages" sits above the first message I haven't read, and the chat opens there.
  const dd = st.dialogs.get(k);
  st.unreadFrom = !around && dd?.unread ? (sorted(k).find((m) => !m.out && m.id > dd.read_inbox_max_id)?.id || 0) : 0;
  renderMessages(true);
  if (st.unreadFrom) $('msgs').querySelector('.unread-sep')?.scrollIntoView?.({ block: 'start' });
  if (around) jumpTo(around); else markRead();
  if (peer(k)?.bot && !sorted(k).length) botStartCard(k);
  if (canWrite(k)) $('text').focus();
}

function renderHead() {
  const k = st.open, p = peer(k);
  if (p?.forum) {
    const tp = st.topics?.[k]?.topics.find((x) => x.id === st.topic);
    $('topic-back').hidden = !st.topic;
    if (st.topic) {
      $('head-avatar').outerHTML = `<div class="avatar small topic-ic" id="head-avatar" style="background:${topicColor(tp?.icon_color)}">${esc((tp?.title || '#')[0])}</div>`;
      $('title').textContent = tp?.title || t('topic'); $('sub').textContent = nameOf(k); $('sub').className = '';
      return;
    }
  } else $('topic-back').hidden = !st.savedPeer;
  if (st.savedPeer && k === st.me) {
    const sp = st.savedPeer;
    $('head-avatar').outerHTML = (sp === st.me ? avatar(st.me, 'small') : avatar(sp, 'small')).replace('class="avatar', 'id="head-avatar" class="avatar');
    fillAvatars($('chat-head'));
    $('title').textContent = sp === st.me ? t('myNotes') : nameOf(sp); $('sub').textContent = t('saved'); $('sub').className = '';
    return;
  }
  $('head-avatar').outerHTML = avatar(k, 'small').replace('class="avatar', 'id="head-avatar" class="avatar');
  fillAvatars($('chat-head'));
  $('title').textContent = nameOf(k);
  const typing = st.typing.get(k);
  $('sub').textContent = typing ? (isGroup(k) ? `${(peer(typing.from)?.name || '').split(' ')[0]} ${actionText(typing)}` : actionText(typing)) : k === st.me ? '' : ui.statusText(p);
  $('sub').className = typing || p?.status === 'online' ? 'on' : '';
}

// ---------- messages ----------
function sorted(k) {
  const all = [...cache(k).byId.values()].sort((a, b) => a.id - b.id);
  // In a forum topic only that topic's messages show (General holds those with no topic).
  if (k === st.open && st.savedPeer) return all.filter((m) => (m.saved_peer || st.me) === st.savedPeer);
  return k === st.open && st.topic ? all.filter((m) => (m.topic || 1) === st.topic) : all;
}
/// What a message I send replies to: the message I picked, or in a forum topic the topic itself.
const replyTarget = () => st.reply || (st.topic > 1 ? st.topic : 0);
function renderMessages(toBottom = false) {
  // A forum shows its topics until one is open; new activity refreshes that list.
  if (peer(st.open)?.forum && !st.topic) { clearTimeout(st.topicsTimer); st.topicsTimer = setTimeout(() => { if (peer(st.open)?.forum && !st.topic) showTopics(st.open); }, 300); return; }
  const k = st.open, list = sorted(k), wrap = $('msgs-wrap');
  const before = wrap.scrollHeight - wrap.scrollTop;
  let html = '', lastDay = '';
  // An album is several messages with one grouped_id; they show as one bubble with a grid.
  const albums = new Map();
  for (const m of list) if (m.grouped_id && m.media?.type === 'photo') { if (!albums.has(m.grouped_id)) albums.set(m.grouped_id, []); albums.get(m.grouped_id).push(m); }
  list.forEach((m, i) => {
    const group = m.grouped_id && albums.get(m.grouped_id);
    if (group && group.length > 1 && group.at(-1) !== m) return;
    const day = ui.dayKey(m.date);
    if (day !== lastDay) { html += `<li class="day">${esc(ui.dayLabel(m.date))}</li>`; lastDay = day; }
    if (st.unreadFrom && (m.id === st.unreadFrom || (group && group[0].id === st.unreadFrom))) html += `<li class="unread-sep"><span>${t('unreadMessages')}</span></li>`;
    const next = list[i + 1];
    const last = !next || next.from !== m.from || next.out !== m.out || next.service || ui.dayKey(next.date) !== day || next.date - m.date > 300;
    const prev = list[i - 1];
    const first = !prev || prev.from !== m.from || prev.out !== m.out || prev.service || ui.dayKey(prev.date) !== day || m.date - prev.date > 300;
    html += group && group.length > 1 ? albumHtml(group, first, last) : msgHtml(m, first, last);
  });
  $('msgs').innerHTML = html;
  for (const li of $('msgs').querySelectorAll('.msg')) wireMsg(li);
  renderReplyKeyboard(k, list);
  fillAvatars($('msgs'));
  const auto = autoFor(st.open);
  for (const box of $('msgs').querySelectorAll('.photo[data-id]')) auto.photo || cache(st.open).byId.get(Number(box.dataset.id))?.media?._url ? loadPhoto(box) : askToLoad(box, () => loadPhoto(box));
  for (const box of $('msgs').querySelectorAll('.sticker-box[data-id], .video[data-id]')) box.classList.contains('video') && !auto.video ? askToLoad(box, () => loadInline(box, true)) : loadInline(box);
  if (toBottom) wrap.scrollTop = wrap.scrollHeight; else wrap.scrollTop = wrap.scrollHeight - before;
  updateJump();
}

function msgHtml(m, first, last) {
  if (m.service) return `<li class="service" data-id="${m.id}">${esc(m.from && m.from !== m.peer ? nameOf(m.from) + ' ' : '')}${esc(ui.serviceText(m.service))}</li>`;
  const k = m.peer, group = isGroup(k), d = st.dialogs.get(k);
  const author = group && !m.out && first ? `<span class="author" style="color:${ui.avatarColor(peer(m.from)?.id || 0)}">${esc(nameOf(m.from))}</span>` : '';
  const fwd = m.fwd_from ? `<span class="fwd">${t('forwarded')} ${esc(peer(m.fwd_from)?.name || m.fwd_from)}</span>` : '';
  const via = m.via && peer(m.via)?.username ? `<span class="via">${t('via')} @${esc(peer(m.via).username)}</span>` : '';
  let quote = '';
  if (m.reply_to) { const r = cache(m.reply_peer || k).byId.get(m.reply_to); quote = `<span class="quote" data-to="${m.reply_to}" ${m.reply_peer ? `data-peer="${esc(m.reply_peer)}"` : ''}><b>${esc(r ? (r.out ? t('you') : nameOf(r.from)) : t('reply'))}${m.reply_peer ? ` · ${esc(nameOf(m.reply_peer))}` : ''}</b><span>${esc(m.quote ? `«${m.quote}»` : r ? ui.previewText(r) : '…')}</span></span>`; }
  let body = '';
  const md = m.media;
  if (md?.type === 'photo') {
    const ratio = md.w && md.h ? `aspect-ratio:${md.w}/${md.h};width:${Math.min(md.w, 420)}px;max-width:100%` : '';
    body += `<span class="photo ${m.text ? '' : 'solo'} ${md.spoiler && !md._shown ? 'spoiled' : ''}" data-id="${m.id}" style="${ratio}">${t('photo')}</span>`;
  } else if (md?.type === 'doc' && md.kind === 'sticker') {
    body += `<span class="sticker-box" data-id="${m.id}">${esc(md.emoji || '🙂')}</span>`;
  } else if (md?.type === 'doc' && (md.kind === 'gif' || md.kind === 'video' || md.kind === 'round')) {
    const ratio = md.w && md.h && md.kind !== 'round' ? `aspect-ratio:${md.w}/${md.h};width:${Math.min(md.w, 420)}px;max-width:100%` : '';
    body += `<span class="video ${md.kind === 'round' ? 'round' : ''} ${m.text ? '' : 'solo'}" data-id="${m.id}" style="${ratio}">${md.kind === 'gif' ? 'GIF' : `<span class="play">▶</span><span class="dur">${ui.duration(md.duration)} · ${ui.size(md.bytes)}</span>`}</span>`;
  } else if (md?.type === 'doc' && md.kind === 'voice') {
    const bars = ui.waveBars(ui.unpackWave(md.waveform), 40);
    body += `<span class="voice" data-id="${m.id}"><button class="vplay" aria-label="${t('play')}">▶</button><span class="wave">${bars.map((v) => `<i style="height:${Math.max(2, Math.round(v / 31 * 26))}px"></i>`).join('')}</span><small class="vdur">${ui.duration(md.duration)}</small></span>`;
  } else if (md?.type === 'doc') {
    const icon = { voice: '🎤', audio: '🎵', video: '🎬', round: '⏺', gif: 'GIF', sticker: md.emoji || '🙂', file: '📄' }[md.kind] || '📄';
    const label = md.kind === 'file' ? (md.name || t('file')) : ui.mediaLabel(md);
    body += `<span class="doc" data-id="${m.id}"><button class="ic" title="${t('download')}">${esc(icon)}</button><span><span class="nm">${esc(label)}</span><span class="sz">${[md.duration ? ui.duration(md.duration) : '', ui.size(md.bytes)].filter(Boolean).join(' · ')}</span></span></span>`;
  } else if (md?.type === 'poll' && md.poll) {
    const p = md.poll, voted = p.answers.some((a) => a.chosen) || p.closed, total = Math.max(1, p.total);
    body += `<span class="poll" data-id="${m.id}"><span class="q">${esc(p.question)}</span><span class="kind">${p.quiz ? t('quiz') : t('poll')}</span>` +
      (voted ? p.answers.map((a) => { const pc = Math.round(100 * a.voters / total); return `<span class="res"><span class="pc">${pc}%</span><span class="${a.chosen ? 'mine' : ''}">${esc(a.text)}</span><span class="bar" style="width:${pc}%"></span></span>`; }).join('') +
        `<span class="total">${p.closed ? t('pollClosed') + ' · ' : ''}${p.total} ${ui.plural(p.total, 'votesP')}</span>${p.public && p.total ? `<button class="voters">${t('showVotes')}</button>` : ''}${!p.closed && !p.quiz ? `<button class="retract">${t('retract')}</button>` : ''}`
      : p.answers.map((a) => `<button class="opt" data-o="${esc(a.option)}">${esc(a.text)}</button>`).join('')) + '</span>';
  } else if (md?.type === 'geo' || md?.type === 'venue') {
    const [lat, lon] = (md.label || '0,0').split(',').map(Number);
    const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
    const head = md.type === 'venue' ? md.title : md.duration ? t('liveLocation') : t('location');
    const sub = md.type === 'venue' ? md.description : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    body += `<a class="geo" href="${url}" target="_blank" rel="noopener noreferrer"><span class="pin">📍</span><b>${esc(head)}</b><small>${esc(sub)} · ${t('openMap')}</small></a>`;
  } else if (md?.type === 'contact') {
    const ck = md.id || '';
    body += `<span class="contact-card"><span class="avatar" style="background:${ui.avatarColor(Number(ck.slice(1)) || md.name.length)}">${esc(ui.initials(md.name))}</span><b>${esc(md.name)}</b><small>${esc(md.label)}</small>${ck && ck !== st.me ? `<button data-open="${esc(ck)}">${t('sendMessageTo')}</button>` : ''}</span>`;
  } else if (md?.type === 'dice') {
    body += `<span class="dice">${esc(md.emoji)}<small>${t('diceValue', md.w)}</small></span>`;
  } else if (md?.type === 'other') body += `<span class="doc"><span class="ic">ⓘ</span><span class="nm">${esc(md.label)}</span></span>`;
  const checks = m.out && k !== st.me ? `<span class="checks">${d && m.id <= d.read_outbox_max_id ? '✓✓' : '✓'}</span>` : '';
  const meta = `<span class="meta">${m.views ? `<span class="views">👁 ${m.views}</span>` : ''}${m.edit_date ? t('edited') + ' ' : ''}${ui.clock(m.date)}${checks}</span>`;
  const reacts = m.reactions?.length ? `<span class="reactions">${m.reactions.map((r) => `<button data-e="${esc(r.emoji)}" class="${r.chosen ? 'mine' : ''}">${esc(r.emoji === 'custom' ? '★' : r.emoji)} ${r.count}</button>`).join('')}</span>` : '';
  const text = m.text ? `<span class="text">${ui.richText(m.text, m.entities)}</span>` : '';
  const safeUrl = /^https?:\/\//i.test(md?.url || '') ? md.url : '';
  const wp = md?.type === 'webpage' ? `<a class="wp ${md.kind}" ${safeUrl ? `href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer"` : ''}>${md.site ? `<b class="site">${esc(md.site)}</b>` : ''}${md.title ? `<b>${esc(md.title)}</b>` : ''}${md.description ? `<span class="desc">${esc(md.description)}</span>` : ''}${md.kind ? `<span class="photo" data-id="${m.id}"></span>` : ''}</a>` : '';
  const av = group && !m.out ? avatar(m.from) : '';
  const sticker = md?.type === 'doc' && md.kind === 'sticker' && !m.text ? 'sticker' : '';
  const inline = m.buttons?.length && m.buttons[0][0]?.kind !== 'reply' ? `<div class="kb">${m.buttons.map((row) => `<div class="kb-row">${row.map((b, j) => `<button data-kb="${esc(b.kind)}" data-kbu="${esc(b.url || '')}" data-kbd="${esc(b.data || '')}">${esc(b.text)}${b.kind === 'url' ? ' ↗' : b.kind === 'copy' ? ' ⧉' : ''}</button>`).join('')}</div>`).join('')}</div>` : '';
  const cm = m.comments_in ? `<button class="comments-btn" data-comments="${m.id}">💬 ${m.replies ? esc(t('commentsN', m.replies)) : t('leaveComment')}<span>›</span></button>` : '';
  return `<li class="msg ${m.out ? 'out' : ''} ${last ? 'last' : ''} ${sticker}" data-id="${m.id}">${av}<div class="bubble">${author}${fwd}${via}${quote}${body}${text}${wp}${meta}${reacts}${cm}</div>${inline}</li>`;
}

function albumHtml(group, first, last) {
  const withText = group.find((x) => x.text) || group.at(-1);
  const html = msgHtml({ ...withText, id: group.at(-1).id, media: null }, first, last);
  const grid = `<span class="album ${withText.text ? '' : 'solo'}">${group.map((x) => `<span class="photo" data-id="${x.id}">${t('photo')}</span>`).join('')}</span>`;
  const at = html.indexOf('</span>', html.indexOf('<span class="author"'));
  return html.includes('<span class="author"') ? html.slice(0, at + 7) + grid + html.slice(at + 7) : html.replace('<div class="bubble">', '<div class="bubble">' + grid);
}

function wireMsg(li) {
  const id = Number(li.dataset.id);
  li.addEventListener('click', (e) => { if (!st.selected) return; e.preventDefault(); e.stopPropagation(); st.selected.has(id) ? st.selected.delete(id) : st.selected.add(id); updateSelect(); }, true);
  if (st.selected?.has(id)) li.classList.add('selected');
  li.oncontextmenu = (e) => { e.preventDefault(); showCtx(id, e.clientX, e.clientY); };
  let timer; li.onpointerdown = (e) => { if (e.pointerType === 'touch') timer = setTimeout(() => showCtx(id, e.clientX, e.clientY), 500); };
  li.onpointerup = li.onpointercancel = () => clearTimeout(timer);
  li.ondblclick = () => startReply(id);
  for (const sp of li.querySelectorAll('.spoiler')) sp.onclick = () => sp.classList.add('show');
  const q = li.querySelector('.quote'); if (q) q.onclick = () => q.dataset.peer ? openChat(q.dataset.peer, { around: Number(q.dataset.to) }) : jumpTo(Number(q.dataset.to));
  for (const b of li.querySelectorAll('[data-kb]')) b.onclick = (e) => { e.stopPropagation(); pressButton(id, b); };
  for (const mm of li.querySelectorAll('.mention[data-peer], .mention[data-user], .mention[data-tag]')) mm.onclick = (e) => { if (st.selected) return; e.stopPropagation(); onMentionClick(mm); };
  for (const b of li.querySelectorAll('.reactions button')) b.onclick = () => toggleReaction(id, b.dataset.e);
  const doc = li.querySelector('.doc[data-id] .ic'); if (doc) doc.onclick = () => openDoc(id, doc);
  const vb = li.querySelector('.voice'); if (vb) wireVoice(id, vb);
  const cb = li.querySelector('[data-comments]'); if (cb) cb.onclick = (e) => { e.stopPropagation(); if (!st.selected) showComments(id); };
  const sb = li.querySelector('.sticker-box[data-id]');
  if (sb) sb.onclick = (e) => { if (st.selected) return; const md = cache(st.open).byId.get(id)?.media; if (md?.set_id) { e.stopPropagation(); showStickerSet({ id: md.set_id, access_hash: md.set_hash }); } };
  for (const a of li.querySelectorAll('a[href]')) a.addEventListener('click', (e) => { if (st.selected || e.ctrlKey || e.metaKey) return; if (openTmeLink(a.href)) { e.preventDefault(); e.stopPropagation(); } });
  for (const b of li.querySelectorAll('.contact-card [data-open]')) b.onclick = (e) => { e.stopPropagation(); const ck = b.dataset.open; if (!peer(ck)) { toast(t('nothing')); return; } openChat(ck); };
  for (const b of li.querySelectorAll('.poll .opt')) b.onclick = () => castVote(id, [b.dataset.o]);
  const rt = li.querySelector('.poll .retract'); if (rt) rt.onclick = () => castVote(id, []);
  const pvb = li.querySelector('.poll .voters'); if (pvb) pvb.onclick = () => showVoters(id);
  const vid = li.querySelector('.video[data-id]'); if (vid && !vid.dataset.gif) vid.onclick = () => playVideo(Number(vid.dataset.id), vid);
}

/// Closing my poll: asks first, since it can't be reopened.
function stopPollAsk(id) {
  const k = st.open, m = cache(k).byId.get(id); if (!m?.media?.poll) return;
  const sheet = modal(`<h3>${t(m.media.poll.quiz ? 'stopQuiz' : 'stopPoll')}?</h3><p>${t('stopPollNote')}</p><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('stopPollBtn')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    $('modal').hidden = true;
    try { applyEvents(await tg.stopPoll(core, s, peer(k) || { is_self: true }, id, m.media.poll.id)); } catch (err) { toast(err.message); }
  };
}
/// Who chose each answer, for a poll with public votes.
async function showVoters(id) {
  const k = st.open, m = cache(k).byId.get(id), p = m?.media?.poll; if (!p) return;
  const sheet = modal(`<h3>${esc(p.question)}</h3><div id="voters-body">${t('loading')}</div><div class="actions"><button data-x="ok">${t('done')}</button></div>`);
  sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; };
  try {
    const r = await tg.pollVotes(core, s, peer(k) || { is_self: true }, id); addPeers(r.peers);
    sheet.querySelector('#voters-body').innerHTML = p.answers.map((a) => {
      const who = r.votes.filter((v) => v.options.includes(a.option));
      return `<div class="sect" data-answer="${esc(a.option)}"><h4>${esc(a.text)} · ${a.voters} ${ui.plural(a.voters, 'votesP')}</h4>${who.map((v) => `<div class="row" data-k="${esc(v.key)}">${avatar(v.key)}<span class="name">${esc(nameOf(v.key))}</span><span class="time">${ui.listTime(v.date)}</span><span></span><span></span></div>`).join('')}</div>`;
    }).join('');
    fillAvatars(sheet);
  } catch (err) { sheet.querySelector('#voters-body').textContent = friendly(err.message); }
}
/// The automatic-download settings for a chat's kind.
function autoFor(k) {
  const kind = !k || k[0] === 'u' ? 'u' : peer(k)?.broadcast ? 'c' : 'g';
  return { ...{ photo: true, video: true }, ...(prefs.auto?.[kind] || {}) };
}
/// With automatic download off, a media box waits for a tap (its size shows when known).
function askToLoad(box, load) {
  const md = cache(st.open).byId.get(Number(box.dataset.id))?.media;
  if (box.querySelector('.dl-btn') || box.querySelector('img, video, canvas')) return;
  box.insertAdjacentHTML('beforeend', `<button class="dl-btn" aria-label="${t('download')}">⬇${md?.bytes ? `<small>${ui.size(md.bytes)}</small>` : ''}</button>`);
  box.querySelector('.dl-btn').onclick = (e) => { e.stopPropagation(); box.querySelector('.dl-btn')?.remove(); load(); };
}
function loadPhoto(box) {
  const m = cache(st.open).byId.get(Number(box.dataset.id)); if (!m) return;
  const show = (url) => {
    box.innerHTML = `<img src="${url}" alt="">`;
    // A spoiler stays blurred until the first tap; then the photo opens as usual.
    box.querySelector('img').onclick = (e) => { if (box.classList.contains('spoiled')) { e.stopPropagation(); box.classList.remove('spoiled'); m.media._shown = true; return; } viewer(m.id); };
  };
  if (m.media._url) return show(m.media._url);
  media.photo(m.media).then((b) => { m.media._url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); if (box.isConnected) show(m.media._url); })
    .catch((err) => { box.textContent = t('photo') + ': ' + err.message; });
}
async function castVote(id, options) {
  try { applyEvents(await tg.vote(core, s, peer(st.open) || { is_self: true }, id, options)); } catch (err) { toast(err.message); }
}

// Animated stickers: unpack the .tgs and play it on a canvas; the thumbnail stays if that fails.
async function playTgs(box, md, px, loops = Infinity) {
  if (!globalThis.DecompressionStream || md.bytes > 1 << 20) return;
  try {
    md._anim ||= await lottie.loadTgs(await media.document(md));
    if (!box.isConnected) return;
    const c = document.createElement('canvas'); c.width = c.height = px; c.className = 'tgs';
    if (!c.getContext?.('2d')) return;
    box.innerHTML = ''; box.append(c);
    box._stop?.(); box._stop = lottie.play(c, md._anim, { loops });
    if (loops !== Infinity) box.onmouseenter = () => { box._stop?.(); box._stop = lottie.play(c, md._anim, { loops: 1 }); };
  } catch (err) { console.warn('animated sticker', err.message); }
}

// Stickers and GIFs play inline; videos show their thumbnail until clicked.
function loadInline(box, asked = false) {
  const m = cache(st.open).byId.get(Number(box.dataset.id)); const md = m?.media; if (!md) return;
  const video = (url, controls = false) => `<video src="${url}" ${controls ? 'controls autoplay' : 'autoplay loop muted playsinline'}></video>`;
  if (md.kind === 'sticker') {
    if (md.mime === 'application/x-tgsticker') { // animated (Lottie): the still thumbnail first, then the animation
      if (md.size_type) media.document(md, md.size_type).then((b) => { if (box.isConnected && !box.querySelector('canvas')) box.innerHTML = `<img src="${URL.createObjectURL(new Blob([b], { type: 'image/webp' }))}" alt="">`; }).catch(() => {});
      playTgs(box, md, 360, prefs.loopStickers && animOn('animStickers') ? Infinity : 1);
      return;
    }
    const show = (url) => { box.innerHTML = md.mime === 'video/webm' ? video(url).replace(' loop', prefs.loopStickers && animOn('animStickers') ? ' loop' : '') : `<img src="${url}" alt="${esc(md.emoji || '')}">`; };
    if (md._url) return show(md._url);
    media.document(md).then((b) => { md._url = URL.createObjectURL(new Blob([b], { type: md.mime })); if (box.isConnected) show(md._url); }).catch(() => {});
  } else if (md.kind === 'gif' && md.bytes < 8 << 20 && ((prefs.autoplayGif && !st.lowPower) || asked)) {
    box.dataset.gif = '1';
    const show = (url) => { box.innerHTML = video(url); };
    if (md._url) return show(md._url);
    media.document(md).then((b) => { md._url = URL.createObjectURL(new Blob([b], { type: md.mime || 'video/mp4' })); if (box.isConnected) show(md._url); }).catch(() => {});
  } else if (md.size_type && !md._url) {
    const put = (url) => { const play = box.querySelector('.play')?.outerHTML || '', d2 = box.querySelector('.dur')?.outerHTML || ''; box.innerHTML = `<img src="${url}" alt="">${play}${d2}`; };
    if (md._thumb) return put(md._thumb);
    media.document(md, md.size_type).then((b) => { md._thumb = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); if (box.isConnected) put(md._thumb); }).catch(() => {});
  }
}
async function playVideo(id, box) {
  const md = cache(st.open).byId.get(id)?.media; if (!md) return;
  if (!md._url) {
    box.querySelector('.play') && (box.querySelector('.play').textContent = '…');
    try { const b = await media.document(md); md._url = URL.createObjectURL(new Blob([b], { type: md.mime || 'video/mp4' })); } catch (err) { toast(err.message); return; }
  }
  box.innerHTML = `<video src="${md._url}" controls autoplay playsinline></video>`; box.onclick = null;
}
// Voice messages: play/pause, the waveform fills as it plays, a click on it seeks.
let playing = null;
function wireVoice(id, box) {
  const btn = box.querySelector('.vplay'), wave = box.querySelector('.wave'), bars = [...wave.children], dur = box.querySelector('.vdur');
  const md = cache(st.open).byId.get(id)?.media; if (!md) return;
  const paint = (a) => { const f = a.duration ? a.currentTime / a.duration : 0; bars.forEach((b, i) => b.classList.toggle('on', i < Math.round(f * bars.length))); dur.textContent = ui.duration(Math.max(0, Math.round((a.duration || md.duration) - a.currentTime))); };
  const load = async () => {
    if (box._audio) return box._audio;
    btn.textContent = '…';
    const b = await media.document(md);
    md._url ||= URL.createObjectURL(new Blob([b], { type: md.mime || 'audio/ogg' }));
    const a = document.createElement('audio'); a.src = md._url; box._audio = a;
    a.ontimeupdate = () => paint(a);
    a.onended = () => { btn.textContent = '▶'; a.currentTime = 0; paint(a); dur.textContent = ui.duration(md.duration); if (playing === a) playing = null; };
    a.onpause = () => { btn.textContent = '▶'; };
    a.onplay = () => { btn.textContent = '❚❚'; };
    return a;
  };
  btn.onclick = async (e) => {
    e.stopPropagation();
    try {
      const a = await load();
      if (!a.paused) { a.pause(); return; }
      if (playing && playing !== a) playing.pause();
      playing = a; btn.textContent = '❚❚'; await a.play?.();
    } catch (err) { btn.textContent = '▶'; toast(err.message); }
  };
  wave.onclick = async (e) => {
    e.stopPropagation();
    try {
      const a = await load(), r = wave.getBoundingClientRect(), f = r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
      a.currentTime = f * (a.duration || md.duration || 0); paint(a);
    } catch (err) { toast(err.message); }
  };
}
/// The recorded voice note's loudness in 100 steps of 0..31, for the waveform the server keeps.
async function recordWave(blob) {
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return new Uint8Array(0);
    const ctx = new AC(), buf = await ctx.decodeAudioData(await blob.arrayBuffer()), ch = buf.getChannelData(0), n = 100, step = Math.max(1, Math.floor(ch.length / n));
    const peaks = Array.from({ length: n }, (_, i) => { let m = 0; for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j++) m = Math.max(m, Math.abs(ch[j])); return m; });
    const top = Math.max(...peaks) || 1; ctx.close?.();
    return ui.packWave(peaks.map((p) => Math.round(p / top * 31)));
  } catch { return new Uint8Array(0); }
}
// Voice and music play in place; other files are saved.
async function openDoc(id, btn) {
  const m = cache(st.open).byId.get(id), md = m?.media; if (!md) return;
  if (md.kind !== 'voice' && md.kind !== 'audio') return downloadDoc(id);
  btn.textContent = '…';
  try {
    const b = await media.document(md);
    md._url ||= URL.createObjectURL(new Blob([b], { type: md.mime || 'audio/ogg' }));
    const a = document.createElement('audio'); a.src = md._url; a.controls = true; a.autoplay = true;
    btn.closest('.doc').querySelector('.nm').replaceWith(a); btn.textContent = '♪';
  } catch (err) { toast(err.message); btn.textContent = '▶'; }
}
/// Media viewer: the chat's photos with the author, date and caption; arrows or ←/→ go through them.
function viewer(id) {
  if (typeof id === 'string') { const v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = `<img src="${id}" alt="">`; v.onclick = () => v.remove(); document.body.append(v); return; }
  const k = st.open, photos = sorted(k).filter((m) => m.media?.type === 'photo' || (m.media?.type === 'webpage' && m.media.id));
  let i = photos.findIndex((m) => m.id === id); if (i < 0) return;
  document.querySelector('.viewer')?.remove();
  const v = document.createElement('div'); v.className = 'viewer gallery'; v.tabIndex = -1;
  v.innerHTML = `<header><span class="who"><b></b><small></small></span><span class="count"></span><a class="icon dl" title="${t('download')}">⤓</a><button class="icon close" title="${t('close')}">✕</button></header>
    <button class="nav prev" aria-label="Previous">‹</button><figure><img alt=""><figcaption></figcaption></figure><button class="nav next" aria-label="Next">›</button>`;
  document.body.append(v);
  const show = () => {
    const m = photos[i];
    v.querySelector('.who b').textContent = m.out ? t('you') : nameOf(m.from || k);
    v.querySelector('.who small').textContent = `${ui.dayLabel(m.date)} ${ui.clock(m.date)}`;
    v.querySelector('.count').textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : '';
    v.querySelector('figcaption').textContent = m.text || '';
    v.querySelector('.prev').hidden = i === 0; v.querySelector('.next').hidden = i === photos.length - 1;
    const img = v.querySelector('img'), dl = v.querySelector('.dl');
    const set = (url) => { if (photos[i] !== m) return; img.src = url; dl.href = url; dl.download = `photo_${m.id}.jpg`; };
    img.removeAttribute('src'); dl.removeAttribute('href');
    if (m.media._url) set(m.media._url);
    else media.photo(m.media).then((b) => { m.media._url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); set(m.media._url); }).catch((err) => toast(err.message));
  };
  const go = (d) => { const n = i + d; if (n >= 0 && n < photos.length) { i = n; show(); } };
  const close = () => { v.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
  document.addEventListener('keydown', onKey, true);
  v.querySelector('.prev').onclick = (e) => { e.stopPropagation(); go(-1); };
  v.querySelector('.next').onclick = (e) => { e.stopPropagation(); go(1); };
  v.querySelector('.close').onclick = close;
  v.querySelector('.dl').onclick = (e) => e.stopPropagation();
  v.querySelector('img').onclick = (e) => { e.stopPropagation(); v.classList.toggle('zoom'); };
  v.onclick = (e) => { if (e.target === v || e.target.tagName === 'FIGURE') close(); };
  show();
  st.viewer = { go, close, get index() { return i; }, get count() { return photos.length; } };
}


async function downloadDoc(id) {
  const m = cache(st.open).byId.get(id); if (!m?.media) return;
  toast(`${t('download')}: ${m.media.name || t('file')}…`);
  try {
    const b = await media.document(m.media);
    const url = URL.createObjectURL(new Blob([b], { type: m.media.mime || 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = m.media.name || 'file'; document.body.append(a); a.click(); a.remove();
    m.media._downloaded = b.length; toast(`${m.media.name || t('file')} · ${ui.size(b.length)}`);
  } catch (err) { toast(err.message); }
}

/// Saved Messages as chats: where the saved messages came from, newest first, and My notes.
async function showSavedChats() {
  const sheet = modal(`<h3>${t('savedChats')}</h3><ul class="pick-list" id="sv-list"><li class="muted">${t('loading')}</li></ul><div class="actions"><button data-x="close">${t('close')}</button></div>`);
  sheet.querySelector('[data-x="close"]').onclick = () => { $('modal').hidden = true; };
  try {
    const r = await tg.savedDialogs(core, s); addPeers(r.peers);
    const byId = new Map(r.messages.map((m) => [m.id, m])), box = sheet.querySelector('#sv-list'); if (!box) return;
    box.innerHTML = r.dialogs.map((d) => { const m = byId.get(d.top), mine = d.peer === st.me; return `<li class="row" data-sp="${esc(d.peer)}">${mine ? avatar(st.me) : avatar(d.peer)}<span class="name">${esc(mine ? t('myNotes') : nameOf(d.peer))}</span><span class="time">${m ? ui.clock(m.date) : ''}</span><span class="sub">${esc(m ? ui.previewText(m).replace(/\s+/g, ' ') : '')}</span><span></span></li>`; }).join('') || `<li class="muted">${t('nothing')}</li>`;
    fillAvatars(box);
    for (const li of box.querySelectorAll('[data-sp]')) li.onclick = () => { $('modal').hidden = true; openChat(st.me, { saved: li.dataset.sp }); };
  } catch (err) { const box = sheet.querySelector('#sv-list'); if (box) box.innerHTML = `<li class="muted">${esc(friendly(err))}</li>`; }
}

/// The pinned messages in the bar above the chat: a tap goes to the one shown and then shows the next older one;
/// with several, "#n" counts from the oldest and ☰ lists them all.
function loadPinned(k) {
  return tg.pinnedAll(core, s, peer(k) || { is_self: true }, 50).then((list) => {
    if (st.open !== k) return;
    st.pins = list; st.pinIdx = 0;
    for (const m of list) cache(k).byId.has(m.id) || cache(k).byId.set(m.id, m);
    renderPinned();
  }).catch(() => {});
}
function renderPinned() {
  const list = st.pins || [], bar = $('pinned');
  if (!list.length) { bar.hidden = true; return; }
  const i = Math.min(st.pinIdx || 0, list.length - 1), m = list[i];
  bar.hidden = false; bar.querySelector('.body > span').textContent = ui.previewText(m);
  $('pinned-n').textContent = list.length > 1 ? ` #${list.length - i}` : '';
  $('pinned-list').hidden = list.length < 2;
  bar.querySelector('.body').onclick = () => { jumpTo(m.id); st.pinIdx = (i + 1) % list.length; renderPinned(); };
  $('pinned-list').onclick = (e) => { e.stopPropagation(); showPinnedList(); };
}
/// Every pinned message of the chat, newest first; Unpin all for those who may pin.
function showPinnedList() {
  const k = st.open, list = st.pins || [];
  const sheet = modal(`<h3>${list.length} ${ui.plural(list.length, 'pinnedP')}</h3><div class="pin-list">${list.map((m) => `<button class="item" data-id="${m.id}"><span class="k">${esc(ui.previewText(m))}<small>${esc(new Date(m.date * 1000).toLocaleString(document.documentElement.lang || 'ru', { dateStyle: 'short', timeStyle: 'short' }))}</small></span></button>`).join('')}</div>
    <div class="actions">${canPin(k) ? `<button data-x="all" class="danger">${t('unpinAll')}</button>` : ''}<button data-x="close">${t('close')}</button></div>`);
  sheet.querySelector('[data-x="close"]').onclick = () => { $('modal').hidden = true; };
  for (const b of sheet.querySelectorAll('[data-id]')) b.onclick = () => { $('modal').hidden = true; jumpTo(Number(b.dataset.id)); };
  const all = sheet.querySelector('[data-x="all"]');
  if (all) all.onclick = () => {
    const c = modal(`<h3>${t('unpinAll')}</h3><p>${t('unpinAllAsk')}</p><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('unpinMsg')}</button></div>`);
    c.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
    c.querySelector('[data-x="ok"]').onclick = async () => {
      $('modal').hidden = true;
      try { await tg.unpinAll(core, s, peer(k) || { is_self: true }); for (const m of cache(k).byId.values()) m.pinned = false; if (st.open === k) { st.pins = []; renderPinned(); } toast(t('unpinAll') + ' ✓'); } catch (err) { toast(friendly(err)); }
    };
  };
}

/// "Send as": in a supergroup where I can also write as a channel I run, an avatar left of the field picks who writes.
async function loadSendAs(k) {
  const btn = $('send-as'); btn.hidden = true; $('send-as-pop').hidden = true;
  const p = peer(k); if (k[0] !== 'h' || p?.broadcast || !canWrite(k)) return;
  try {
    const r = st.sendAsCache?.[k] || await tg.sendAsList(core, s, p); addPeers(r.peers);
    (st.sendAsCache ||= {})[k] = r;
    if (st.open !== k || r.keys.length < 2) return;
    if (!(st.sendAs ||= {})[k]) { const f = await tg.fullChat(core, s, p).catch(() => null); st.sendAs[k] = f?.send_as || st.me; }
    if (st.open !== k) return;
    const draw = () => { btn.innerHTML = avatar(st.sendAs[k], 'small'); fillAvatars(btn); btn.title = nameOf(st.sendAs[k]); };
    draw(); btn.hidden = false;
    btn.onclick = () => {
      const pop = $('send-as-pop');
      pop.innerHTML = `<div class="set-title">${t('sendAsTitle')}</div>` + r.keys.map((x, i) => `<button data-as="${esc(x)}" ${r.roles[i] === 'premium' ? 'disabled' : ''}>${avatar(x, 'small')}<span>${esc(x === st.me ? nameOf(st.me) : nameOf(x))}<small>${x === st.me ? t('personalAccount') : r.roles[i] === 'premium' ? 'Premium' : esc(ui.statusText(peer(x)))}</small></span>${st.sendAs[k] === x ? ' ✓' : ''}</button>`).join('');
      fillAvatars(pop); pop.hidden = false;
      for (const b of pop.querySelectorAll('[data-as]')) b.onclick = async () => {
        pop.hidden = true; const x = b.dataset.as, before = st.sendAs[k];
        st.sendAs[k] = x; draw();
        try { await tg.saveSendAs(core, s, p, x === st.me ? { is_self: true } : peer(x)); } catch (err) { st.sendAs[k] = before; draw(); toast(friendly(err)); }
      };
    };
  } catch {}
}

/// The bar over a chat with someone new: Report spam, Add contact, Block, ✕.
function loadPeerBar(k) {
  $('peer-bar').hidden = true;
  const p = peer(k); if (!p || k === st.me || p.bot || p.contact || k[0] === 'h' && p.broadcast) return;
  tg.peerSettings(core, s, p).then((ps) => {
    if (st.open !== k || !(ps.report_spam || ps.add_contact || ps.block_contact)) return;
    $('pb-spam').hidden = !ps.report_spam; $('pb-add').hidden = !ps.add_contact || k[0] !== 'u'; $('pb-block').hidden = !ps.block_contact || ps.report_spam || k[0] !== 'u';
    $('peer-bar').hidden = false;
    $('pb-close').onclick = async () => { $('peer-bar').hidden = true; try { await tg.hidePeerSettings(core, s, p); } catch {} };
    $('pb-add').onclick = () => contactSheet(k);
    $('pb-block').onclick = () => reportSpamSheet(k, false);
    $('pb-spam').onclick = () => reportSpamSheet(k, true);
  }).catch(() => {});
}
/// Report spam (and block the user, or leave the group), or only block.
function reportSpamSheet(k, report) {
  const p = peer(k), user = k[0] === 'u';
  const sheet = modal(`<h3>${report ? t('reportSpam') : t('blockUser')}</h3><p>${esc(report ? (user ? t('reportSpamUser') : t('reportSpamChat')) : t('blockAsk'))}</p>
    ${report && user ? `<label class="item"><input type="checkbox" class="switch" id="rs-block" checked> <span class="k">${t('blockUser')}</span></label>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${report ? t('report') : t('block')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const blockToo = !report || !!sheet.querySelector('#rs-block')?.checked;
    $('modal').hidden = true;
    try {
      if (report) await tg.reportSpam(core, s, p);
      if (user && blockToo) { await tg.block(core, s, p, true); (st.blockedSet ||= new Set()).add(k); }
      $('peer-bar').hidden = true;
      toast(report ? t('reported') : t('blockUser') + ' ✓');
    } catch (err) { toast(friendly(err)); }
  };
}
/// Private chats and Saved Messages always; groups and channels where I'm an admin.
const canPin = (k) => k[0] === 'u' || !!peer(k)?.admin;
function pinMsg(id) {
  const k = st.open, m = cache(k).byId.get(id); if (!m) return;
  const p = peer(k) || { is_self: true };
  const doIt = async (opts) => { try { applyEvents(await tg.pinMessage(core, s, p, id, opts)); } catch (err) { toast(err.message); } };
  if (m.pinned) return doIt({ unpin: true });
  if (k === st.me) return doIt({});
  const user = k[0] === 'u';
  const sheet = modal(`<h3>${t('pinMsg')}</h3><label class="item"><input type="checkbox" class="switch" id="pin-opt" checked> <span class="k">${user ? `${t('pinForBoth')} ${esc(nameOf(k))}` : t('notifyAll')}</span></label>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('pinMsg')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = () => { const on = sheet.querySelector('#pin-opt').checked; $('modal').hidden = true; doIt(user ? { oneSide: !on } : { silent: !on }); };
}
/// Opens the chat at the first message sent on that day (YYYY-MM-DD, local time).
async function jumpToDate(day) {
  const k = st.open; if (!k || !day) return;
  const start = new Date(day + 'T00:00:00').getTime() / 1000;
  try {
    const r = await tg.historyFromDate(core, s, peer(k) || { is_self: true }, start, 1);
    addPeers(r.peers);
    const m = r.messages[0];
    if (!m) { toast(t('noMessagesThen')); return; }
    cache(k).byId.set(m.id, m); jumpTo(m.id);
  } catch (err) { toast(err.message); }
}
function jumpTo(id) {
  const li = $('msgs').querySelector(`[data-id="${id}"]`);
  if (!li) { openChat(st.open, { around: id }); return; }
  li.scrollIntoView?.({ block: 'center' }); li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash');
}
function updateJump() {
  const w = $('msgs-wrap'); st.atBottom = w.scrollHeight - w.scrollTop - w.clientHeight < 80;
  const d = st.dialogs.get(st.open);
  $('jump').hidden = st.atBottom && !cache(st.open).detached;
  $('jump-n').textContent = d?.unread || '';
  $('jump-at').hidden = !d?.mentions;
  $('jump-react').hidden = !d?.reactions_unread;
  $('jump-at-n').textContent = d?.mentions > 1 ? d.mentions : '';
}
/// The ❤ button: goes to my oldest message with a new reaction; once gone through, all are seen.
async function nextReaction() {
  const k = st.open, d = st.dialogs.get(k); if (!k || !d?.reactions_unread) return;
  try {
    const res = await tg.unreadReactions(core, s, peer(k) || { is_self: true }, 20);
    addPeers(res.peers);
    const seen = (st.reactSeen ||= {})[k] ||= new Set();
    const m = res.messages.find((x) => !seen.has(x.id));
    if (m) { seen.add(m.id); cache(k).byId.set(m.id, { ...(cache(k).byId.get(m.id) || {}), ...m }); jumpTo(m.id); }
    d.reactions_unread = Math.max(0, res.messages.filter((x) => !seen.has(x.id)).length);
    if (!d.reactions_unread) { await tg.readReactions(core, s, peer(k) || { is_self: true }); delete st.reactSeen[k]; }
    updateJump(); renderChats();
  } catch (err) { toast(err.message); }
}
/// The @ button: jumps to the oldest unread message that mentions me and marks it seen.
async function nextMention() {
  const k = st.open, d = st.dialogs.get(k); if (!k || !d?.mentions) return;
  try {
    const res = await tg.unreadMentions(core, s, peer(k) || { is_self: true }, 1);
    addPeers(res.peers);
    const m = res.messages[0];
    if (!m) { d.mentions = 0; updateJump(); renderChats(); return; }
    cache(k).byId.has(m.id) || cache(k).byId.set(m.id, m);
    jumpTo(m.id);
    await tg.readContents(core, s, peer(k) || { is_self: true }, [m.id]);
    d.mentions = Math.max(0, d.mentions - 1); updateJump(); renderChats();
  } catch (err) { toast(err.message); }
}
async function loadOlder() {
  const k = st.open, c = cache(k), topic = st.topic;
  if (!k || c.loading || (topic ? c.topicAll?.[topic] : c.all)) return;
  c.loading = true;
  try {
    const oldest = sorted(k)[0]?.id || 0;
    if (topic) {
      const res = await tg.topicHistory(core, s, peer(k), topic, { limit: 50, offsetId: oldest });
      addPeers(res.peers); for (const m of res.messages) c.byId.set(m.id, m);
      (c.topicAll ||= {})[topic] = res.messages.length < 50;
      if (st.open === k && st.topic === topic) renderMessages();
      return;
    }
    const res = await tg.history(core, s, peer(k) || { is_self: true }, { limit: 50, offsetId: oldest });
    addPeers(res.peers);
    for (const m of res.messages) c.byId.set(m.id, m);
    c.all = res.messages.length < 50;
    if (st.open === k) renderMessages();
  } finally { c.loading = false; }
}
async function markRead() {
  const k = st.open, d = st.dialogs.get(k);
  if (!k || !d || !d.unread || document.hidden) return;
  const max = sorted(k).at(-1)?.id || d.top_message;
  d.unread = 0; renderChats(); updateJump();
  await tg.readHistory(core, s, peer(k) || { is_self: true }, max).catch(() => {});
}

// ---------- context menu and actions ----------
// ---------- keyboard shortcuts ----------
/// Esc closes what is on top (a menu, a dialog, the reply bar, then the chat); Alt+↑/↓ goes to the
/// chat above or below; Ctrl+↑ replies to the newest message; Ctrl+F searches the chat list;
/// typing anywhere outside a field goes into the composer.
function onShortcut(e) {
  const field = e.target?.closest?.('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape') {
    const popup = ['ctx', 'menu', 'emoji', 'new-menu', 'mention-pop', 'attach-menu'].some((id) => !$(id).hidden);
    if (popup || !$('modal').hidden) { closePopups(); $('modal').hidden = true; return; }
    if (!$('settings').hidden) { const b = $('settings').querySelector('[data-back]'); if (b) b.click(); else $('settings').hidden = true; return; }
    if (st.reply || st.edit) { st.reply = null; st.edit = null; showBar(); return; }
    if (st.selected) { $('select-bar').querySelector('.close').click(); return; }
    if (st.open && !field) { $('chat-back').click(); }
    return;
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const rows = [...$('chats').querySelectorAll('.row[data-k]')].map((r) => r.dataset.k).filter((k) => k !== 'archive');
    if (!rows.length) return;
    e.preventDefault();
    const i = rows.indexOf(st.open), next = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowUp' ? -1 : 1)));
    if (rows[next] !== st.open) openChat(rows[next]);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp' && st.open && canWrite(st.open)) {
    const last = sorted(st.open).filter((m) => !m.service).at(-1);
    if (last) { e.preventDefault(); startReply(last.id); }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F') && !e.shiftKey) {
    e.preventDefault(); $('search').focus(); return;
  }
  if (!field && st.open && canWrite(st.open) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && $('modal').hidden) {
    $('text').focus();
  }
}

function closePopups() { for (const id of ['ctx', 'menu', 'emoji', 'sticker-menu', 'send-as-pop', 'new-menu', 'mention-pop', 'attach-menu', 'fmt-bar']) $(id).hidden = true; }

// ---------- formatting the selected text ----------
// The composer writes Markdown (**bold**, __italic__, ~~strike~~, `code`, ||spoiler||, [text](url));
// selecting text shows these buttons, and Ctrl+B / Ctrl+I / Ctrl+Shift+X / Ctrl+Shift+M / Ctrl+Shift+P / Ctrl+K do the same.
const FMT = { bold: ['**', '**'], italic: ['__', '__'], strike: ['~~', '~~'], code: ['`', '`'], spoiler: ['||', '||'] };
function wrapSelection(kind, url = '') {
  const ta = $('text'), a = ta.selectionStart, b = ta.selectionEnd; if (a === b) return false;
  const v = ta.value, sel = v.slice(a, b);
  const [open, close] = kind === 'link' ? ['[', `](${url})`] : FMT[kind];
  // A second press takes the same mark off again.
  if (kind !== 'link' && v.slice(a - open.length, a) === open && v.slice(b, b + close.length) === close) {
    ta.value = v.slice(0, a - open.length) + sel + v.slice(b + close.length); ta.setSelectionRange(a - open.length, b - open.length);
  } else {
    ta.value = v.slice(0, a) + open + sel + close + v.slice(b); ta.setSelectionRange(a + open.length, b + open.length);
  }
  ta.dispatchEvent(new (ta.ownerDocument.defaultView?.Event || Event)('input')); ta.focus(); return true;
}
function askLink() {
  const ta = $('text'), a = ta.selectionStart, b = ta.selectionEnd; if (a === b) return;
  const sheet = modal(`<h3>${t('addLink')}</h3><input id="link-url" type="url" placeholder="https://" autocomplete="off"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ta.focus(); };
  sheet.querySelector('[data-x="ok"]').onclick = () => {
    let url = sheet.querySelector('#link-url').value.trim(); if (!url) return;
    if (!/^(https?|tg):\/\//i.test(url)) url = 'https://' + url;
    $('modal').hidden = true; ta.setSelectionRange(a, b); wrapSelection('link', url);
  };
  sheet.querySelector('#link-url').focus();
}
function updateFmtBar() {
  const ta = $('text'); $('fmt-bar').hidden = ta.selectionStart === ta.selectionEnd || document.activeElement !== ta;
}

// ---------- polls, locations and contacts from the attach menu ----------
function newPollSheet() {
  const k = st.open; if (!k) return;
  const sheet = modal(`<h3>${t('newPoll')}</h3><div class="poll-form"><input type="text" id="poll-q" placeholder="${t('pollQuestion')}" maxlength="255">
    <div class="opts" id="poll-opts"></div><button type="button" id="poll-add">＋ ${t('addOption')}</button>
    <label class="item"><input type="checkbox" class="switch" id="poll-anon" checked> <span class="k">${t('anonymous')}</span></label>
    <label class="item"><input type="checkbox" class="switch" id="poll-multi"> <span class="k">${t('multipleAnswers')}</span></label>
    <label class="item"><input type="checkbox" class="switch" id="poll-quiz"> <span class="k">${t('quizMode')}<small id="poll-quiz-hint" hidden>${t('rightAnswer')}</small></span></label></div>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('create')}</button></div>`);
  const opts = sheet.querySelector('#poll-opts');
  const addOpt = () => { if (opts.children.length >= 10) return; const r = document.createElement('div'); r.className = 'row2'; r.innerHTML = `<input type="radio" name="poll-right" hidden><input type="text" placeholder="${t('pollOption')}" maxlength="100">`; opts.append(r); };
  addOpt(); addOpt();
  sheet.querySelector('#poll-add').onclick = addOpt;
  const quiz = sheet.querySelector('#poll-quiz'), multi = sheet.querySelector('#poll-multi');
  quiz.onchange = () => { for (const r of opts.querySelectorAll('[type=radio]')) r.hidden = !quiz.checked; sheet.querySelector('#poll-quiz-hint').hidden = !quiz.checked; if (quiz.checked) multi.checked = false; };
  multi.onchange = () => { if (multi.checked && quiz.checked) { quiz.checked = false; quiz.onchange(); } };
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const rows = [...opts.children].map((r) => ({ text: r.querySelector('[type=text]').value.trim(), right: r.querySelector('[type=radio]').checked })).filter((r) => r.text);
    const question = sheet.querySelector('#poll-q').value.trim();
    if (!question || rows.length < 2 || (quiz.checked && !rows.some((r) => r.right))) { toast(quiz.checked && rows.length >= 2 && question ? t('rightAnswer') : t('pollNeeds')); return; }
    $('modal').hidden = true;
    try {
      applyEvents(await tg.sendPoll(core, s, peer(k) || { is_self: true }, { question, answers: rows.map((r) => r.text), multiple: multi.checked, quiz: quiz.checked, correct: Math.max(0, rows.findIndex((r) => r.right)), public: !sheet.querySelector('#poll-anon').checked }, { replyTo: replyTarget() }));
      st.reply = null; showBar();
    } catch (err) { toast(err.message); }
  };
  sheet.querySelector('#poll-q').focus();
}
function shareLocation() {
  const k = st.open, geo = globalThis.navigator?.geolocation; if (!k) return;
  if (!geo) { toast(t('noLocation')); return; }
  toast(t('locating'));
  geo.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lon } = pos.coords;
    const sheet = modal(`<h3>${t('sendLocation')}</h3><p class="muted">${lat.toFixed(5)}, ${lon.toFixed(5)}</p><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('send')}</button></div>`);
    sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
    sheet.querySelector('[data-x="ok"]').onclick = async () => { $('modal').hidden = true; try { applyEvents(await tg.sendLocation(core, s, peer(k) || { is_self: true }, lat, lon, { replyTo: replyTarget() })); st.reply = null; showBar(); } catch (err) { toast(err.message); } };
  }, () => toast(t('noLocation')), { enableHighAccuracy: true, timeout: 15000 });
}
async function shareContact() {
  const k = st.open; if (!k) return;
  const [ck] = await pickContacts(false, t('shareContact')); if (!ck) return;
  const p = peer(ck); if (!p?.phone) { toast(t('nothing')); return; }
  const [first, ...rest] = (p.name || '').split(' ');
  try { applyEvents(await tg.sendContact(core, s, peer(k) || { is_self: true }, { phone: p.phone, first, last: rest.join(' ') }, { replyTo: replyTarget() })); st.reply = null; showBar(); } catch (err) { toast(err.message); }
}
function showCtx(id, x, y) {
  const k = st.open, m = cache(k).byId.get(id); if (!m) return;
  // Text selected inside this message becomes the quote of a reply.
  const sel = (globalThis.getSelection?.()?.toString() || '').trim();
  st.ctxQuote = sel && m.text && m.text.includes(sel) ? { id, text: sel, offset: m.text.indexOf(sel) } : null;
  const own = m.out;
  const prot = !!peer(k)?.noforwards;
  const items = [['reply', '↩'], ...(isGroup(k) && !own && m.from?.[0] === 'u' && m.from !== st.me ? [['replyPrivately', '👤']] : []), ...(own && !m.fwd_from && (m.text || m.media) ? [['edit', '✎']] : []), ...(m.text && !prot ? [['copy', '⧉']] : []), ...(m.media?.type === 'doc' && m.media.kind === 'gif' && !prot ? [['saveGif', '🎞']] : []), ...(m.media?.type === 'doc' && m.media.kind === 'sticker' ? [[(st.faved || new Set()).has(String(m.media.id)) ? 'favRemove' : 'favAdd', '⭐']] : []), ...(prot ? [] : [['forward', '↪']]), ...(own && m.media?.type === 'poll' && m.media.poll && !m.media.poll.closed ? [['stopPoll', '⏹']] : []), ...(canPin(k) ? [[m.pinned ? 'unpinMsg' : 'pinMsg', '📌']] : []), ...(k[0] === 'h' ? [['link', '🔗']] : []), ['select', '☑'], ['del', '🗑']];
  if (!canWrite(k)) items.splice(0, 1);
  const ctx = $('ctx');
  const quick = quickReactions(k), cfg = st.reactCfg?.[k];
  ctx.innerHTML = (quick.length ? `<div class="react">${quick.map((e) => `<button data-e="${esc(e)}">${esc(e)}</button>`).join('')}${cfg?.mode === 1 ? '' : `<button class="more" data-more aria-label="${t('allReactions')}">⌄</button>`}</div>` : '') +
    items.map(([a, i]) => `<button data-a="${a}" class="${a === 'del' ? 'danger' : ''}">${i} ${t(a)}</button>`).join('');
  ctx.hidden = false;
  ctx.style.left = Math.min(x, (globalThis.innerWidth || 1200) - 260) + 'px'; ctx.style.top = Math.min(y, (globalThis.innerHeight || 800) - 320) + 'px';
  for (const b of ctx.querySelectorAll('[data-e]')) b.onclick = () => { closePopups(); toggleReaction(id, b.dataset.e); };
  if (k[0] !== 'u' && !cfg) tg.fullChat(core, s, peer(k)).then((f) => noteReactions(k, f)).catch(() => {});
  const moreBtn = ctx.querySelector('[data-more]'); if (moreBtn) moreBtn.onclick = async (e) => {
    e.stopPropagation();
    try {
      st.allReactions ||= (await tg.availableReactions(core, s)).filter((r) => !r.premium);
      const row = ctx.querySelector('.react'); row.classList.add('all');
      row.innerHTML = st.allReactions.map((r) => `<button data-e="${esc(r.emoji)}" title="${esc(r.title)}">${esc(r.emoji)}</button>`).join('');
      for (const b of row.querySelectorAll('[data-e]')) b.onclick = () => { closePopups(); toggleReaction(id, b.dataset.e); };
    } catch (err) { toast(err.message); }
  };
  if (own && (k[0] === 'c' || (k[0] === 'h' && !peer(k)?.broadcast)) && (peer(k)?.members || 0) <= 100) {
    tg.readBy(core, s, peer(k), id).then((list) => {
      if (ctx.hidden || st.open !== k || !list.length) return;
      const b = document.createElement('button'); b.dataset.a = 'seen'; b.textContent = `👁 ${t('readBy')}: ${list.length}`;
      ctx.querySelector('.react').after(b);
      b.onclick = () => {
        closePopups();
        const sheet = modal(`<h3>${t('readBy')}</h3><ul class="pick-list">${list.map((r) => `<li class="row" data-k="${esc(r.peer)}">${avatar(r.peer)}<span class="name">${esc(nameOf(r.peer))}</span><span></span><span class="sub">${esc(ui.dayLabel(r.date))} ${esc(ui.clock(r.date))}</span><span></span></li>`).join('')}</ul><div class="actions"><button data-x="cancel">${t('close')}</button></div>`);
        fillAvatars(sheet); sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
      };
    }).catch(() => {});
  }
  // Who reacted: in groups and private chats (in channels only for admins), a line with the count opens the list.
  const nReact = (m.reactions || []).reduce((n, r) => n + r.count, 0);
  if (nReact && (k[0] !== 'h' || !peer(k)?.broadcast || peer(k)?.admin)) {
    const b = document.createElement('button'); b.dataset.r = 'reactors'; b.textContent = `❤ ${nReact} ${ui.plural(nReact, 'reactionsP')}`;
    ctx.querySelector('.react').after(b);
    b.onclick = () => { closePopups(); showReactors(k, id); };
  }
  for (const b of ctx.querySelectorAll('[data-a]')) b.onclick = () => { closePopups(); ({ reply: startReply, replyPrivately, saveGif: saveGifFrom, favAdd: faveFrom, favRemove: faveFrom, edit: startEdit, copy: copyText, forward: forwardMsg, link: copyLink, pinMsg, unpinMsg: pinMsg, select: startSelect, del: deleteMsg, stopPoll: stopPollAsk })[b.dataset.a](id); };
}
function showBar() {
  const bar = $('bar'), r = st.edit || st.reply;
  if (!r) { bar.hidden = true; return; }
  const elsewhere = st.reply && st.replyPeer && st.replyPeer !== st.open;
  const m = cache(elsewhere ? st.replyPeer : st.open).byId.get(r);
  bar.hidden = false;
  bar.querySelector('b').textContent = st.edit ? t('editing') : `${t('replyTo')} ${m ? (m.out ? t('you') : nameOf(m.from)) : ''}${elsewhere ? ` · ${nameOf(st.replyPeer)}` : ''}`;
  bar.querySelector('.body span').textContent = st.reply && st.quote ? `«${st.quote.text}»` : m ? ui.previewText(m) : '';
}
/// Answers a group message in a private chat with its author, as Telegram's "Reply privately".
async function replyPrivately(id) {
  const g = st.open, m = cache(g).byId.get(id); if (!m?.from || !peer(m.from)) return;
  await openChat(m.from);
  st.edit = null; st.reply = id; st.replyPeer = g; st.quote = null; showBar(); $('text').focus();
}
function startReply(id) { st.replyPeer = null; st.edit = null; st.reply = id; st.quote = st.ctxQuote?.id === id ? st.ctxQuote : null; st.ctxQuote = null; showBar(); $('text').focus(); }
async function replaceMedia(k, m, f) {
  const img = /^image\/(jpeg|png|webp)$/.test(f.type);
  const sheet = modal(`<h3>${t('replaceMedia')}: ${esc(f.name)}</h3><p class="muted">${ui.size(f.size)}</p><input id="cap" placeholder="${t('caption')}" value="${esc($('text').value)}"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  const go = await new Promise((ok) => { sheet.querySelector('[data-x="cancel"]').onclick = () => ok(false); sheet.querySelector('[data-x="ok"]').onclick = () => ok(true); });
  const caption = sheet.querySelector('#cap').value.trim(); $('modal').hidden = true;
  if (!go) return;
  const bytes = new Uint8Array(await (f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer()));
  st.edit = null; showBar(); $('text').value = ''; grow(); updateSendButton();
  try {
    const ev = await tg.editMedia(core, s, peer(k) || { is_self: true }, m.id, bytes, { name: f.name, mime: f.type || 'application/octet-stream', asPhoto: img, caption, onProgress: (n, total) => toast(`${t('uploading')} ${Math.round(100 * n / total)}%`) });
    applyEvents(ev);
  } catch (err) { toast(err.message); }
}
function startEdit(id) {
  const m = cache(st.open).byId.get(id); st.reply = null; st.edit = id; showBar();
  $('text').value = toMarkdown(m.text || '', m.entities || []); grow(); $('text').focus();
}
function toMarkdown(text, ents) {
  const marks = { bold: '**', italic: '__', strike: '~~', spoiler: '||', code: '`', pre: '```' };
  const ins = [];
  for (const e of ents) { const mk = marks[e.type]; if (mk) ins.push([e.offset, mk], [e.offset + e.length, mk]); else if (e.type === 'text_url') ins.push([e.offset, '['], [e.offset + e.length, `](${e.url})`]); }
  ins.sort((a, b) => b[0] - a[0]);
  let out = text; for (const [o, s2] of ins) out = out.slice(0, o) + s2 + out.slice(o);
  return out;
}
function copyText(id) { const m = cache(st.open).byId.get(id); navigator.clipboard?.writeText(m.text); toast(t('copy') + ' ✓'); }

function modal(html) {
  const md = $('modal'); md.hidden = false; md.querySelector('.sheet').innerHTML = html;
  md.onclick = (e) => { if (e.target === md) md.hidden = true; };
  return md.querySelector('.sheet');
}
function deleteMsg(id) {
  const k = st.open, m = cache(k).byId.get(id);
  const both = k[0] === 'u' && k !== st.me || k[0] === 'c';
  const sheet = modal(`<h3>${t('del')}</h3><p>${esc(ui.previewText(m))}</p>${both && m.out ? `<label class="item"><input type="checkbox" id="revoke" class="switch" checked> ${t('delAll')}</label>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('del')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const revoke = sheet.querySelector('#revoke')?.checked ?? false;
    $('modal').hidden = true;
    try { await tg.deleteMessages(core, s, peer(k) || { is_self: true }, [id], revoke); removeMessages(k, [id]); } catch (err) { toast(err.message); }
  };
}
function removeMessages(k, ids) {
  const scopes = k ? [k] : [...st.msgs.keys()].filter((x) => x[0] !== 'h');
  for (const key of scopes) {
    const c = cache(key); let hit = false;
    for (const id of ids) hit = c.byId.delete(id) || hit;
    const d = st.dialogs.get(key);
    if (hit && d && ids.includes(d.top_message)) { const top = sorted(key).at(-1); d.top = top; d.top_message = top?.id || 0; }
    if (hit && key === st.open) renderMessages();
  }
  renderChats();
}
function forwardMsg(id) {
  const from = st.open, ids = Array.isArray(id) ? id : [id];
  const list = [...st.dialogs.values()].filter((d) => canWrite(d.peer)).sort(byDate);
  const sheet = modal(`<h3>${t('forwardTo')}</h3><input id="fw-q" type="search" placeholder="${t('search')}"><label class="item"><input type="checkbox" class="switch" id="fw-hide"> <span class="k">${t('hideSender')}</span></label><ul id="fw-list" style="list-style:none;margin:0;padding:0">${list.map(chatRow).join('')}</ul>`);
  fillAvatars(sheet);
  sheet.querySelector('#fw-q').oninput = (e) => { const q = e.target.value.toLowerCase(); for (const li of sheet.querySelectorAll('.row')) li.hidden = !nameOf(li.dataset.k).toLowerCase().includes(q); };
  for (const li of sheet.querySelectorAll('.row')) li.onclick = async () => {
    const dropAuthor = !!sheet.querySelector('#fw-hide')?.checked;
    $('modal').hidden = true;
    const to = li.dataset.k;
    try { const ev = await tg.forward(core, s, peer(from) || { is_self: true }, ids, peer(to) || { is_self: true }, { dropAuthor }); st.selected = null; updateSelect(); applyEvents(ev); toast(`${t('forward')} → ${nameOf(to)}`); }
    catch (err) { toast(err.message); }
  };
}
async function copyLink(id) {
  try { const r = await tg.messageLink(core, s, peer(st.open), id); st.lastLink = r.link; try { await globalThis.navigator?.clipboard?.writeText(r.link); } catch {} toast(t('linkCopied')); } catch (err) { toast(err.message); }
}
async function toggleReaction(id, emoji) {
  const k = st.open, m = cache(k).byId.get(id); if (!m) return;
  const mine = m.reactions?.find((r) => r.chosen);
  const next = mine?.emoji === emoji ? '' : emoji;
  // Update at once, the server has the final word on the next history load.
  m.reactions = (m.reactions || []).map((r) => r.chosen ? { ...r, chosen: false, count: r.count - 1 } : r).filter((r) => r.count > 0);
  if (next) { const r = m.reactions.find((x) => x.emoji === next); if (r) { r.count++; r.chosen = true; } else m.reactions.push({ emoji: next, count: 1, chosen: true }); }
  renderMessages();
  try { await tg.react(core, s, peer(k) || { is_self: true }, id, next); } catch (err) { toast(err.message); }
}

// ---------- composer ----------
function grow() { const ta = $('text'); ta.style.height = 'auto'; ta.style.height = Math.min(200, ta.scrollHeight) + 'px'; updateSendButton(); }
/// silent: send without sound. A link preview the person closed above the field is left out.
async function send({ silent = false } = {}) {
  const k = st.open, raw = $('text').value; if (!k || !raw.trim()) return;
  const noPreview = !!st.noPreview && st.noPreview === raw.match(URL_RE)?.[0];
  st.noPreview = null; $('link-bar').hidden = true;
  const { text, entities: ents0 } = ui.parseMarkdown(raw.trim());
  // [Name](tg://user?id=42), as the @ picker inserts it, mentions a user without a username.
  const entities = ents0.map((e) => { const m = e.type === 'text_url' && /^tg:\/\/user\?id=(\d+)$/.exec(e.url); const u = m && peer('u' + m[1]); return u ? { ...e, type: 'mention_name', url: `${u.id}:${u.access_hash}` } : e; });
  const p = peer(k) || { is_self: true };
  $('text').value = ''; grow(); saveDraft(k, ''); $('mention-pop').hidden = true;
  if (st.edit) {
    const id = st.edit; st.edit = null; showBar();
    try { applyEvents(await tg.editText(core, s, p, id, text, entities)); } catch (err) { toast(err.message); }
    return;
  }
  const replyTo = replyTarget(), quote = st.reply ? st.quote : null, replyPeer = st.reply && st.replyPeer && st.replyPeer !== k ? peer(st.replyPeer) : null;
  st.reply = null; st.quote = null; st.replyPeer = null; showBar();
  try {
    const as = st.sendAs?.[k] && st.sendAs[k] !== st.me ? peer(st.sendAs[k]) : null;
    const res = await tg.sendText(core, s, p, text, { replyTo, entities, quote, replyPeer, silent, noPreview, sendAs: as });
    const sent = res.events.find((e) => e.kind === 'sent');
    if (sent) { addMessage({ peer: k, id: sent.ids[0], out: true, date: sent.max_id, from: as ? as.key : st.me, text, entities, reply_to: replyTo, reply_peer: replyPeer?.key || '', quote: quote?.text || '', reactions: [], edit_date: 0, views: 0 }); if (st.open === k) renderMessages(true); renderChats(); }
    applyEvents(res);
    tg.typing(core, s, p, true).catch(() => {});
  } catch (err) { toast(err.message); $('text').value = raw; }
}
function addMessage(m) {
  const c = cache(m.peer); const fresh = !c.byId.has(m.id); c.byId.set(m.id, m);
  let d = st.dialogs.get(m.peer);
  if (!d) { loadDialogs(0).catch(() => {}); return fresh; }
  if (!d.top || m.id >= d.top.id) { d.top = m; d.top_message = m.id; }
  if (fresh && !m.out && !(st.open === m.peer && !document.hidden && st.atBottom)) d.unread++;
  return fresh;
}

async function attach(files) {
  const k = st.open; if (!k || !files.length) return;
  // While editing a message with a photo or file, the picked file replaces it, as in Telegram.
  const em = st.edit && cache(k).byId.get(st.edit);
  if (em?.media && ['photo', 'doc'].includes(em.media.type)) return replaceMedia(k, em, files[0]);
  for (const f of files) {
    const img = /^image\/(jpeg|png|webp)$/.test(f.type);
    const sheet = modal(`<h3>${esc(f.name)}</h3><p class="muted">${ui.size(f.size)}</p>${img ? `<label class="item"><input type="checkbox" id="as-photo" class="switch" checked> ${t('sendPhoto')}</label>` : ''}${img ? `<label class="item"><input type="checkbox" id="as-spoiler" class="switch"> ${t('asSpoiler')}</label>` : ''}
      <input id="cap" placeholder="${t('caption')}"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">➤</button></div>`);
    const go = await new Promise((ok) => { sheet.querySelector('[data-x="cancel"]').onclick = () => ok(false); sheet.querySelector('[data-x="ok"]').onclick = () => ok(true); });
    const asPhoto = !!sheet.querySelector('#as-photo')?.checked, caption = sheet.querySelector('#cap').value, spoiler = !!sheet.querySelector('#as-spoiler')?.checked;
    $('modal').hidden = true;
    if (!go) continue;
    const bytes = new Uint8Array(await (f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer()));
    tg.chatAction(core, s, peer(k) || { is_self: true }, asPhoto ? 'photo' : (f.type || '').startsWith('video/') ? 'video' : 'file').catch(() => {});
    try {
      const res = await tg.sendFile(core, s, peer(k) || { is_self: true }, bytes, { name: f.name, mime: f.type || 'application/octet-stream', asPhoto, caption, spoiler, replyTo: replyTarget(),
        onProgress: (n, total) => toast(`${t('uploading')} ${f.name}: ${Math.round(100 * n / total)}%`) });
      st.reply = null; showBar(); applyEvents(res);
    } catch (err) { toast(err.message); }
  }
}

// ---------- live updates ----------
function onUpdate(data) { applyEvents(tg.events(core, data), true); }
/// After a long break the server only says that a channel moved on: fetch its newest messages.
async function reloadChannel(k) {
  try {
    const h = await tg.history(core, s, peer(k), { limit: 30 }); addPeers(h.peers);
    for (const m of h.messages) addMessage(m);
    renderChats(); if (st.open === k) renderMessages(true);
  } catch (err) { console.warn('channel reload', err.message); }
}
function applyEvents(ev, pushed = false) {
  addPeers(ev.peers);
  let redraw = false, list = false;
  for (const e of ev.events) {
    if (e.kind === 'new' && e.msg) {
      const m = e.msg; if (m.out && !m.from) m.from = st.me;
      const fresh = addMessage(m); list = true;
      if (m.peer === st.open) { redraw = true; if (!m.out) markRead(); }
      if (pushed && fresh && !m.out) notify(m);
      if (st.typing.has(m.peer)) { st.typing.delete(m.peer); if (m.peer === st.open) renderHead(); }
    } else if (e.kind === 'draft') {
      const text = e.from || '';
      st.syncedDraft[e.peer] = text;
      if (e.peer !== st.open) { saveDraft(e.peer, text, false); list = true; }
    } else if (e.kind === 'pinned' || e.kind === 'unpinned') {
      for (const id of e.ids) { const m = cache(e.peer).byId.get(id); if (m) m.pinned = e.kind === 'pinned'; }
      if (e.peer === st.open) loadPinned(e.peer);
    } else if (e.kind === 'channel_too_long' && st.dialogs.has(e.peer)) {
      reloadChannel(e.peer);
    } else if (e.kind === 'edit' && e.msg) {
      const c = cache(e.msg.peer); const old = c.byId.get(e.msg.id); if (old?.media?._url && e.msg.media) e.msg.media._url = old.media._url;
      c.byId.set(e.msg.id, e.msg);
      const d = st.dialogs.get(e.msg.peer); if (d?.top?.id === e.msg.id) d.top = e.msg;
      if (e.msg.peer === st.open) redraw = true; list = true;
    } else if (e.kind === 'delete') removeMessages(e.peer || null, e.ids);
    else if (e.kind === 'read_out') { const d = st.dialogs.get(e.peer); if (d) { d.read_outbox_max_id = Math.max(d.read_outbox_max_id, e.max_id); list = true; if (e.peer === st.open) redraw = true; } }
    else if (e.kind === 'read_in') { const d = st.dialogs.get(e.peer); if (d && e.max_id >= d.top_message) { d.unread = 0; list = true; } }
    else if (e.kind === 'typing') {
      clearTimeout(st.typing.get(e.peer)?.timer);
      if (e.action === 'cancel') { st.typing.delete(e.peer); list = true; if (e.peer === st.open) renderHead(); continue; }
      st.typing.set(e.peer, { from: e.from || e.peer, action: e.action || 'typing', timer: setTimeout(() => { st.typing.delete(e.peer); renderChats(); if (st.open === e.peer) renderHead(); }, 6000) });
      list = true; if (e.peer === st.open) renderHead();
    } else if (e.kind.startsWith('status:')) { const p = peer(e.peer); if (p) { p.status = e.kind.slice(7); if (e.peer === st.open) renderHead(); } }
  }
  if (redraw) { const keep = st.atBottom; renderMessages(keep); }
  if (list) renderChats();
}

let audio;
function notify(m) {
  const d = st.dialogs.get(m.peer); if (!d || d.muted) return;
  if (prefs.sound && document.hidden) {
    try { audio ||= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = 0.05; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.12); } catch {}
  }
  if (prefs.notify && document.hidden && globalThis.Notification?.permission === 'granted') {
    const n = new Notification(nameOf(m.peer), { body: prefs.previews && st.scopes[scopeOf(m.peer)].previews ? ui.previewText(m) : t('message'), tag: m.peer });
    n.onclick = () => { focus(); openChat(m.peer); n.close(); };
  }
}

// ---------- search ----------
/// "печатает…", "записывает голосовое…" and the other chat actions.
const actionText = (ty) => t('act_' + (ty?.action || 'typing'));
let searchSeq = 0;
const SEARCH_TABS = [['chats', 'tabChats'], ['media', 'tabMedia'], ['links', 'tabLinks'], ['files', 'tabFiles'], ['music', 'tabMusic'], ['voice', 'tabVoice']];
/// What a hit shows under the chat name: the file's name, the link, or the message preview.
function searchLine(m) {
  const md = m.media;
  if (md?.type === 'doc' && md.kind === 'file') return `📄 ${md.name || t('file')}`;
  if (md?.type === 'webpage') return `🔗 ${md.title || md.url || ''} ${m.text || ''}`.trim();
  return ui.previewText(m);
}
async function runSearch(q, { close = false } = {}) {
  const res = $('results'), seq = ++searchSeq;
  if (close) st.searchTab = 'chats';
  // With a media tab chosen, an empty query lists that kind of message from all chats.
  const on = !!q || (st.searchTab || 'chats') !== 'chats';
  $('chats').hidden = on; res.hidden = !on; $('search-back').hidden = !on; $('menu-btn').hidden = on;
  if (!on) return;
  const low = q.toLowerCase();
  const local = [...st.dialogs.values()].filter((d) => nameOf(d.peer).toLowerCase().includes(low)).map((d) => d.peer);
  const tab = st.searchTab || 'chats';
  const tabs = `<nav class="tabs search-tabs">${SEARCH_TABS.map(([id, label]) => `<button data-stab="${id}" class="${id === tab ? 'on' : ''}">${t(label)}</button>`).join('')}</nav>`;
  const wireTabs = () => { for (const b of res.querySelectorAll('[data-stab]')) b.onclick = () => { st.searchTab = b.dataset.stab; runSearch($('search').value.trim()); }; };
  const openRows = () => { for (const r of res.querySelectorAll('.row')) r.onclick = () => { $('search').value = ''; runSearch('', { close: true }); openChat(r.dataset.k, r.dataset.m ? { around: Number(r.dataset.m) } : {}); }; };
  if (tab !== 'chats') {
    res.innerHTML = tabs + `<div class="group-title">${t('loading')}</div>`; wireTabs();
    try {
      const r = await tg.searchIn(core, s, null, q, tab, { limit: 40 });
      if (seq !== searchSeq) return;
      addPeers(r.peers); for (const m of r.messages) cache(m.peer).byId.set(m.id, m);
      res.innerHTML = tabs + (r.messages.length ? r.messages.map((m) => `<div class="row" data-k="${esc(m.peer)}" data-m="${m.id}">${avatar(m.peer)}<span class="name">${esc(nameOf(m.peer))}</span><span class="time">${ui.listTime(m.date)}</span><span class="sub">${esc(searchLine(m))}</span><span></span></div>`).join('') : `<div class="group-title">${t('nothing')}</div>`);
      fillAvatars(res); wireTabs(); openRows();
    } catch (err) { res.innerHTML = tabs + `<div class="group-title">${esc(err.message)}</div>`; wireTabs(); }
    return;
  }
  const draw = (peers, msgs) => {
    let html = tabs + `<div class="group-title">${t('searchChats')}</div>` + (peers.length ? peers.map((k) => `<div class="row" data-k="${esc(k)}">${avatar(k)}<span class="name">${esc(nameOf(k))}</span><span></span><span class="sub">${esc(peer(k)?.username ? '@' + peer(k).username : ui.statusText(peer(k)))}</span><span></span></div>`).join('') : `<div class="group-title">${t('nothing')}</div>`);
    if (msgs) html += `<div class="group-title">${t('searchMessages')}</div>` + (msgs.length ? msgs.map((m) => `<div class="row" data-k="${esc(m.peer)}" data-m="${m.id}">${avatar(m.peer)}<span class="name">${esc(nameOf(m.peer))}</span><span class="time">${ui.listTime(m.date)}</span><span class="sub">${esc(ui.previewText(m))}</span><span></span></div>`).join('') : `<div class="group-title">${t('nothing')}</div>`);
    res.innerHTML = html; fillAvatars(res); wireTabs(); openRows();
  };
  draw(local, null);
  if (q.length < 2) return;
  try {
    const [found, msgs] = await Promise.all([tg.searchPeers(core, s, q), tg.search(core, s, null, q, { limit: 30 })]);
    if (seq !== searchSeq) return;
    addPeers(found.peers); addPeers(msgs.peers);
    for (const m of msgs.messages) cache(m.peer).byId.set(m.id, m);
    const peers = [...new Set([...local, ...found.mine, ...found.results])];
    draw(peers, msgs.messages);
  } catch (err) { console.error(err); }
}
let chatSearchHits = [], chatSearchAt = 0;
/// In a group's search, the 👤 button limits the search to one member's messages.
async function pickSearchFrom() {
  const k = st.open;
  let keys = [];
  try { const f = await tg.fullChat(core, s, peer(k)); addPeers(f.peers); keys = f.keys; } catch {}
  if (!keys.length) keys = [...new Set(sorted(k).map((m) => m.from).filter((x) => x && x[0] === 'u'))];
  const sheet = modal(`<h3>${t('searchFrom')}</h3><ul class="pick-list">${keys.map((m) => `<li class="row" data-k="${esc(m)}">${avatar(m)}<span class="name">${esc(m === st.me ? t('you') : nameOf(m))}</span><span></span><span class="sub"></span><span></span></li>`).join('')}</ul><div class="actions"><button data-x="cancel">${t('cancel')}</button></div>`);
  fillAvatars(sheet);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  for (const li of sheet.querySelectorAll('.row')) li.onclick = () => {
    $('modal').hidden = true; st.searchFrom = li.dataset.k;
    const chip = $('chat-search-who'); chip.hidden = false; chip.innerHTML = `${esc(li.dataset.k === st.me ? t('you') : nameOf(li.dataset.k))} <button class="icon" aria-label="${t('cancel')}">✕</button>`;
    chip.querySelector('button').onclick = () => { st.searchFrom = null; chip.hidden = true; runChatSearch($('chat-search-q').value.trim()); };
    runChatSearch($('chat-search-q').value.trim());
  };
}
async function runChatSearch(q) {
  const from = st.searchFrom;
  if (!q && !from) { $('chat-search-n').textContent = ''; chatSearchHits = []; return; }
  const res = from ? await tg.searchFrom(core, s, peer(st.open), peer(from), q, { limit: 50 }) : await tg.search(core, s, peer(st.open) || { is_self: true }, q, { limit: 50 });
  addPeers(res.peers);
  chatSearchHits = res.messages.map((m) => m.id); chatSearchAt = 0;
  $('chat-search-n').textContent = chatSearchHits.length ? `1 / ${chatSearchHits.length}` : t('nothing');
  if (chatSearchHits.length) jumpTo(chatSearchHits[0]);
}

// ---------- info panel ----------
// ---------- deleting a group or channel I own ----------
function deleteForAllSheet(k) {
  const p = peer(k), what = p.broadcast ? 'deleteChannel' : 'deleteGroup';
  const sheet = modal(`<h3>${t(what)}: ${esc(p.name)}</h3><p>${t(p.broadcast ? 'deleteChannelNote' : 'deleteGroupNote')}</p>
    <label class="item"><input type="checkbox" id="del-sure"> <span class="k">${t('deleteSure')}</span></label>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger" disabled>${t(what)}</button></div>`);
  const ok = sheet.querySelector('[data-x="ok"]');
  sheet.querySelector('#del-sure').onchange = (e) => { ok.disabled = !e.target.checked; };
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  ok.onclick = async () => {
    if (!sheet.querySelector('#del-sure').checked) return;
    $('modal').hidden = true;
    try {
      await tg.deleteForAll(core, s, p);
      st.dialogs.delete(k); st.msgs.delete(k); $('info').hidden = true;
      if (st.open === k) { st.open = null; $('chat-head').hidden = true; $('msgs-wrap').hidden = true; $('composer').hidden = true; $('readonly').hidden = true; $('pinned').hidden = true; $('empty').hidden = false; }
      renderChats(); toast(t(what) + ' ✓');
    } catch (err) { toast(err.message); }
  };
}

// ---------- a channel's discussion group ----------
async function discussionSheet(k, f) {
  const sheet = modal(`<h3>${t('discussion')}</h3><p>${t('discussionNote')}</p><div id="disc-body">${t('loading')}</div>
    <div class="actions">${f.linked ? `<button data-x="unlink" class="danger">${t('unlinkGroup')}</button>` : ''}<button data-x="cancel">${t('cancel')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  const set = async (g) => { $('modal').hidden = true; try { await tg.setDiscussion(core, s, peer(k), g); f.linked = g ? g.key : ''; toast(t('discussion') + ' ✓'); showInfo(); } catch (err) { toast(err.message); } };
  const ub = sheet.querySelector('[data-x="unlink"]'); if (ub) ub.onclick = () => set(null);
  try {
    const r = await tg.groupsForDiscussion(core, s); addPeers(r.peers);
    sheet.querySelector('#disc-body').innerHTML = r.keys.map((x) => `<div class="row${x === f.linked ? ' active' : ''}" data-group="${esc(x)}">${avatar(x)}<span class="name">${esc(nameOf(x))}</span><span class="time">${x === f.linked ? '✓' : ''}</span><span class="sub">${peer(x)?.members ? `${peer(x).members} ${ui.plural(peer(x).members, 'membersP')}` : ''}</span><span></span></div>`).join('') || `<p class="muted">${t('noGroups')}</p>`;
    fillAvatars(sheet);
    for (const r0 of sheet.querySelectorAll('[data-group]')) r0.onclick = () => { if (r0.dataset.group !== f.linked) set(peer(r0.dataset.group)); };
  } catch (err) { sheet.querySelector('#disc-body').textContent = friendly(err.message); }
}

// ---------- recent actions ----------
/// What admins did in a channel or supergroup, newest first, with a search.
async function adminLogSheet(k, q = '') {
  const p = peer(k);
  const sheet = modal(`<h3>${t('recentActions')}</h3><input id="log-q" type="search" placeholder="${t('search')}" value="${esc(q)}"><div id="log-body" class="log">${t('loading')}</div><div class="actions"><button data-x="ok">${t('done')}</button></div>`);
  sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; };
  let timer; sheet.querySelector('#log-q').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => fill(e.target.value.trim()), 300); };
  const fill = async (query) => {
    const body = sheet.querySelector('#log-body');
    try {
      const r = await tg.adminLog(core, s, p, { q: query }); addPeers(r.peers);
      if (!sheet.isConnected || sheet.querySelector('#log-q').value.trim() !== query) return;
      body.innerHTML = r.events.length ? r.events.map((e) => `<div class="row" data-log="${esc(e.id)}">${avatar(e.user)}<span class="name">${esc(nameOf(e.user))}</span><span class="time">${ui.listTime(e.date)}</span><span class="sub wrap">${esc(ui.logText(e, nameOf))}</span><span></span></div>`).join('')
        : `<p class="muted">${t(query ? 'nothingFound' : 'noActions')}</p>`;
      fillAvatars(body);
    } catch (err) { body.textContent = friendly(err.message); }
  };
  fill(q);
}

// ---------- adding and renaming a contact ----------
function contactSheet(k) {
  const p = peer(k), [first, ...rest] = (p?.name || '').split(' ');
  const sheet = modal(`<h3>${t(p?.contact ? 'editContact' : 'addToContacts')}</h3><input id="cs-first" placeholder="${t('first')}" value="${esc(first || '')}"><input id="cs-last" placeholder="${t('last')}" value="${esc(rest.join(' '))}">
    ${p?.contact ? '' : `<label class="item"><span class="k">${t('shareMyPhone')}<small>${t('shareMyPhoneNote', esc(p?.name || ''))}</small></span><input type="checkbox" class="switch" id="cs-share" checked></label>`}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t(p?.contact ? 'save' : 'add')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const f = sheet.querySelector('#cs-first').value.trim(), l = sheet.querySelector('#cs-last').value.trim(); if (!f) return;
    $('modal').hidden = true;
    try { const ev = await tg.saveContact(core, s, p, f, l, { share: !!sheet.querySelector('#cs-share')?.checked }); addPeers(ev.peers || []); peer(k).contact = true; peer(k).name = [f, l].filter(Boolean).join(' '); renderHead(); renderChats(); showInfo(); } catch (err) { toast(err.message); }
  };
  sheet.querySelector('#cs-first').focus();
}

// ---------- reactions allowed in a chat ----------
function reactSummary(f) { return f.reactions_mode === 2 ? t('reactNone') : f.reactions_mode === 1 ? `${f.reactions.length} ${t('reactSomeN')}` : t('reactAll'); }
/// Remembers what a chat allows, from its full info, for the message menu.
function noteReactions(k, f) { (st.reactCfg ||= {})[k] = { mode: f.reactions_mode || 0, list: f.reactions || [] }; }
/// The reactions the message menu offers in this chat: Telegram's quick ones, or only the allowed ones.
function quickReactions(k) {
  const c = st.reactCfg?.[k]; if (!c || k[0] === 'u') return ui.QUICK_REACTIONS;
  if (c.mode === 2) return [];
  return c.mode === 1 ? c.list.slice(0, 8) : ui.QUICK_REACTIONS;
}
async function reactionsSheet(k, f) {
  let all = []; try { all = st.allReactions ||= (await tg.availableReactions(core, s)).filter((r) => !r.premium); } catch {}
  const mode = f.reactions_mode || 0, chosen = new Set(mode === 1 ? f.reactions : all.map((r) => r.emoji));
  const sheet = modal(`<h3>${t('reactionsTitle')}</h3><div class="sect">${[[0, 'reactAll'], [1, 'reactSome'], [2, 'reactNone']].map(([v, key]) => `<label class="item"><input type="radio" name="rmode" value="${v}" ${mode === v ? 'checked' : ''}> <span class="k">${t(key)}</span></label>`).join('')}</div>
    <div class="sect" id="react-pick"><h4>${t('reactPick')}</h4><div class="react-grid">${all.map((r) => `<label title="${esc(r.title)}"><input type="checkbox" data-re="${esc(r.emoji)}" ${chosen.has(r.emoji) ? 'checked' : ''}> ${esc(r.emoji)}</label>`).join('')}</div></div>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  const pick = sheet.querySelector('#react-pick'), cur = () => Number(sheet.querySelector('[name="rmode"]:checked')?.value || 0);
  const show = () => { pick.hidden = cur() !== 1; }; show();
  for (const r of sheet.querySelectorAll('[name="rmode"]')) r.onchange = show;
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const m = cur(), list = [...sheet.querySelectorAll('[data-re]')].filter((b) => b.checked).map((b) => b.dataset.re);
    if (m === 1 && !list.length) { toast(t('pickOneReaction')); return; }
    $('modal').hidden = true;
    try { await tg.setReactions(core, s, peer(k), m, list); f.reactions_mode = m; f.reactions = m === 1 ? list : []; noteReactions(k, f); toast(t('reactionsTitle') + ' ✓'); showInfo(); } catch (err) { toast(err.message); }
  };
}

// ---------- invite links and join requests ----------
/// One line about a link: who used it and its limits.
function inviteLine(inv) {
  const parts = [`${inv.usage} ${ui.plural(inv.usage, 'joinedP')}`];
  if (inv.usage_limit) parts.push(t('leftN', Math.max(0, inv.usage_limit - inv.usage)));
  if (inv.request_needed) parts.push(t('withApproval') + (inv.requested ? ` · ${inv.requested}` : ''));
  if (inv.expire_date) parts.push((inv.expire_date * 1000 < Date.now() ? t('expired') : t('expiresOn')) + ' ' + new Date(inv.expire_date * 1000).toLocaleDateString());
  return parts.join(' · ');
}
async function copyInvite(link) { try { await globalThis.navigator?.clipboard?.writeText(link); } catch {} st.lastCopied = link; toast(t('linkCopied')); }
/// The chat's invite links: the main one, extra ones with limits, revoked ones; create, copy, revoke, delete.
async function invitesSheet(k) {
  const p = peer(k);
  const sheet = modal(`<h3>${t('inviteLinks')}</h3><div id="inv-body">${t('loading')}</div>`);
  try {
    const [live, gone] = await Promise.all([tg.invites(core, s, p), tg.invites(core, s, p, { revoked: true })]);
    const main = live.invites.find((x) => x.permanent) || live.invites[0], extra = live.invites.filter((x) => x !== main);
    const row = (inv, acts) => `<div class="item inv" data-link="${esc(inv.link)}"><span>🔗</span><span class="k">${esc(inv.title || inv.link.replace(/^https:\/\//, ''))}<small>${esc(inviteLine(inv))}</small></span>${acts}</div>`;
    sheet.querySelector('#inv-body').innerHTML = `${main ? `<div class="sect"><h4>${t('mainLink')}</h4>${row(main, `<button data-copy>${t('copyBtn')}</button><button data-revoke class="danger">${t('revoke')}</button>`)}</div>` : ''}
      <div class="sect"><h4>${t('extraLinks')}</h4><button class="item" id="inv-new"><span>＋</span><span class="k">${t('newLink')}</span></button>${extra.map((x) => row(x, `<button data-copy>${t('copyBtn')}</button><button data-revoke class="danger">${t('revoke')}</button>`)).join('')}</div>
      ${gone.invites.length ? `<div class="sect"><h4>${t('revokedLinks')}</h4>${gone.invites.map((x) => row(x, `<button data-del class="danger">${t('deleteBtn')}</button>`)).join('')}</div>` : ''}
      <div class="actions"><button data-x="ok">${t('done')}</button></div>`;
    sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; };
    sheet.querySelector('#inv-new').onclick = () => newInviteSheet(k);
    const linkOf = (b) => b.closest('[data-link]').dataset.link;
    for (const b of sheet.querySelectorAll('[data-copy]')) b.onclick = () => copyInvite(linkOf(b));
    for (const b of sheet.querySelectorAll('[data-revoke]')) b.onclick = async () => { try { await tg.revokeInvite(core, s, p, linkOf(b)); toast(t('revoke') + ' ✓'); invitesSheet(k); } catch (err) { toast(err.message); } };
    for (const b of sheet.querySelectorAll('[data-del]')) b.onclick = async () => { try { await tg.deleteInvite(core, s, p, linkOf(b)); invitesSheet(k); } catch (err) { toast(err.message); } };
  } catch (err) { sheet.querySelector('#inv-body').textContent = friendly(err.message); }
}
function newInviteSheet(k) {
  const EXP = [[t('never'), 0], [t('hour1'), 3600], [t('day1'), 86400], [t('week1'), 7 * 86400]];
  const sheet = modal(`<h3>${t('newLink')}</h3>
    <div class="sect" style="padding:8px 16px;display:grid;gap:10px"><input id="inv-title" maxlength="32" placeholder="${t('linkName')}">
    <label class="item"><span class="k">${t('requestApproval')}<small>${t('requestApprovalNote')}</small></span><input type="checkbox" class="switch" id="inv-approve"></label>
    <label>${t('expiresIn')} <select id="inv-exp">${EXP.map(([l, v]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
    <label id="inv-limit-l">${t('usageLimit')} <input id="inv-limit" type="number" min="0" max="99999" placeholder="${t('noLimit')}" style="width:8em"></label></div>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('create')}</button></div>`);
  const ap = sheet.querySelector('#inv-approve');
  ap.onchange = () => { sheet.querySelector('#inv-limit-l').hidden = ap.checked; };
  sheet.querySelector('[data-x="cancel"]').onclick = () => invitesSheet(k);
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const exp = Number(sheet.querySelector('#inv-exp').value);
    const opts = { title: sheet.querySelector('#inv-title').value.trim(), expire: exp ? Math.floor(Date.now() / 1000) + exp : 0, limit: ap.checked ? 0 : Number(sheet.querySelector('#inv-limit').value) || 0, requestNeeded: ap.checked };
    try { const inv = await tg.newInvite(core, s, peer(k), opts); await copyInvite(inv.link); invitesSheet(k); } catch (err) { toast(err.message); }
  };
  sheet.querySelector('#inv-title').focus();
}
/// People who asked to join through a link that needs approval: add or dismiss each.
async function joinRequestsSheet(k) {
  const p = peer(k);
  const sheet = modal(`<h3>${t('joinRequests')}</h3><div id="req-body">${t('loading')}</div>`);
  try {
    const r = await tg.joinRequests(core, s, p); addPeers(r.peers);
    sheet.querySelector('#req-body').innerHTML = (r.requests.length ? r.requests.map((x) => `<div class="row" data-req="${esc(x.key)}">${avatar(x.key)}<span class="name">${esc(nameOf(x.key))}</span><span class="time">${ui.listTime(x.date)}</span><span class="sub">${esc(x.about || ui.statusText(peer(x.key)))}</span><span><button data-ok>${t(p.broadcast ? 'addToChannel' : 'addToGroup')}</button><button data-no>${t('dismiss')}</button></span></div>`).join('')
      : `<p class="muted">${t('noRequests')}</p>`) + `<div class="actions"><button data-x="ok">${t('done')}</button></div>`;
    fillAvatars(sheet);
    sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; showInfo(); };
    for (const b of sheet.querySelectorAll('[data-ok], [data-no]')) b.onclick = async () => {
      const key = b.closest('[data-req]').dataset.req;
      try { await tg.answerJoin(core, s, p, peer(key), b.hasAttribute('data-ok')); joinRequestsSheet(k); } catch (err) { toast(err.message); }
    };
  } catch (err) { sheet.querySelector('#req-body').textContent = friendly(err.message); }
}

/// What one member may do in a supergroup (on top of the group's permissions), or a ban.
function restrictSheet(chat, m, bits) {
  const B = tg.BANNED, list = permList(chat).filter((r) => !((chat.banned || 0) & B[r]));
  const sheet = modal(`<h3>${t('restrictMember')}: ${esc(nameOf(m))}</h3><div class="sect"><h4>${t('whatCanMember')}</h4>${list.map((r) => `<label class="item"><span class="k">${t('perm_' + r)}</span><input type="checkbox" class="switch" data-perm="${r}" ${bits & B[r] ? '' : 'checked'}></label>`).join('')}</div>
    <div class="actions"><button data-x="ban" class="danger">${t('banMember')}</button><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  const close = () => { $('modal').hidden = true; };
  const apply = async (n) => { close(); try { await tg.restrictMember(core, s, chat, peer(m), n); toast(t(n & 512 ? 'banMember' : 'restrictMember') + ' ✓'); showInfo(); } catch (err) { toast(err.message); } };
  sheet.querySelector('[data-x="cancel"]').onclick = close;
  sheet.querySelector('[data-x="ban"]').onclick = () => apply(512);
  sheet.querySelector('[data-x="ok"]').onclick = () => apply([...sheet.querySelectorAll('[data-perm]')].reduce((n, b) => (b.checked ? n : n | B[b.dataset.perm]), 0));
}
/// The people removed from a supergroup or channel, to let back in.
async function bannedSheet(k) {
  const p = peer(k);
  const sheet = modal(`<h3>${t('removedUsers')}</h3><div id="ban-body">${t('loading')}</div><div class="actions"><button data-x="ok">${t('done')}</button></div>`);
  sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; };
  try {
    const r = await tg.bannedMembers(core, s, p); addPeers(r.peers);
    sheet.querySelector('#ban-body').innerHTML = r.keys.length ? r.keys.map((x) => `<div class="row" data-banned="${esc(x)}">${avatar(x)}<span class="name">${esc(nameOf(x))}</span><span class="time"></span><span class="sub">${t('removedNote')}</span><button data-unban>${t('unban')}</button></div>`).join('') : `<p class="muted">${t('noRemoved')}</p>`;
    fillAvatars(sheet);
    for (const b of sheet.querySelectorAll('[data-unban]')) b.onclick = async () => { const x = b.closest('[data-banned]').dataset.banned; try { await tg.restrictMember(core, s, p, peer(x), 0); bannedSheet(k); } catch (err) { toast(err.message); } };
  } catch (err) { sheet.querySelector('#ban-body').textContent = friendly(err.message); }
}
/// "8/9": how many of a group's permissions members have.
function permSummary(p) { const list = permList(p); return `${list.filter((r) => !((p.banned || 0) & tg.BANNED[r])).length}/${list.length}`; }
function permList(p) { return ['text', 'media', 'stickers', 'links', 'polls', 'addMembers', 'pin', 'changeInfo', ...(p.forum ? ['topics'] : [])]; }
/// What every member of a group may do (its default permissions), as in Telegram's Permissions page.
function permissionsSheet(k) {
  const p = peer(k), B = tg.BANNED, list = permList(p), banned = p.banned || 0;
  const sheet = modal(`<h3>${t('permissions')}</h3><div class="sect"><h4>${t('whatCanMembers')}</h4>${list.map((r) => `<label class="item"><span class="k">${t('perm_' + r)}</span><input type="checkbox" class="switch" data-perm="${r}" ${banned & B[r] ? '' : 'checked'}></label>`).join('')}</div>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  // Without text, nothing else can be sent either, as in Telegram.
  const text = sheet.querySelector('[data-perm="text"]'), sends = ['media', 'stickers', 'links', 'polls'].map((r) => sheet.querySelector(`[data-perm="${r}"]`));
  text.onchange = () => { if (!text.checked) for (const b of sends) b.checked = false; };
  for (const b of sends) b.addEventListener('change', () => { if (b.checked) text.checked = true; });
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    let bits = banned & ~list.reduce((n, r) => n | B[r], 0);
    for (const b of sheet.querySelectorAll('[data-perm]')) if (!b.checked) bits |= B[b.dataset.perm];
    $('modal').hidden = true;
    try { const ev = await tg.setPermissions(core, s, p, bits); addPeers(ev.peers || []); peer(k).banned = bits; toast(t('permissions') + ' ✓'); showInfo(); } catch (err) { toast(err.message); }
  };
}
/// What an admin may do in a channel or supergroup, and their title (supergroups), as in Telegram's admin page.
function adminSheet(chat, m, isAdmin, bits, rank) {
  const R = tg.RIGHTS, broadcast = !!chat.broadcast;
  const list = broadcast ? ['changeInfo', 'post', 'editPosts', 'deleteMsgs', 'inviteUsers', 'manageCalls', 'addAdmins']
    : ['changeInfo', 'deleteMsgs', 'banUsers', 'inviteUsers', 'pinMsgs', ...(chat.forum ? ['manageTopics'] : []), 'manageCalls', 'anonymous', 'addAdmins'];
  // a new admin starts with everything but adding admins and staying anonymous, as in Telegram
  const start = isAdmin ? bits : list.reduce((n, r) => (r === 'addAdmins' || r === 'anonymous' ? n : n | R[r]), 0);
  const sheet = modal(`<h3>${t(isAdmin ? 'adminRights' : 'makeAdmin')}: ${esc(nameOf(m))}</h3>
    <div class="sect"><h4>${t('whatCanAdmin')}</h4>${list.map((r) => `<label class="item"><span class="k">${t('right_' + r)}</span><input type="checkbox" class="switch" data-right="${r}" ${start & R[r] ? 'checked' : ''}></label>`).join('')}</div>
    ${broadcast ? '' : `<div class="sect"><h4>${t('adminTitle')}</h4><input id="adm-rank" maxlength="16" placeholder="${t('adminRole')}" value="${esc(rank)}"></div>`}
    <div class="actions">${isAdmin ? `<button data-x="dismiss" class="danger">${t('dismissAdmin')}</button>` : ''}<button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  const close = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="cancel"]').onclick = close;
  const save = async (n) => {
    close();
    try { await tg.setAdminRights(core, s, chat, peer(m), n, sheet.querySelector('#adm-rank')?.value.trim() || ''); toast(t(n ? (isAdmin ? 'adminRights' : 'makeAdmin') : 'dismissAdmin') + ' ✓'); showInfo(); } catch (err) { toast(err.message); }
  };
  sheet.querySelector('[data-x="ok"]').onclick = () => {
    const n = [...sheet.querySelectorAll('[data-right]')].reduce((x, b) => (b.checked ? x | R[b.dataset.right] : x), 0);
    if (!n) { toast(t('pickOneRight')); return; }
    save(n);
  };
  const d = sheet.querySelector('[data-x="dismiss"]'); if (d) d.onclick = () => save(0);
}
function editChatInfo(k, about) {
  const p = peer(k);
  const pub = k[0] === 'h' && p.admin;
  const sheet = modal(`<h3>${t('editChat')}</h3><input id="ec-title" value="${esc(p.name)}"><textarea id="ec-about" rows="3" placeholder="${t('description')}">${esc(about || '')}</textarea>
    ${pub ? `<label class="item"><span class="k">${t(p.broadcast ? 'channelType' : 'groupType')}<small>${t('publicLinkNote')}</small></span></label><div style="display:flex;align-items:center;gap:4px;padding:0 16px">t.me/<input id="ec-user" value="${esc(p.username || '')}" placeholder="${t('privateChat')}" maxlength="32"></div><small id="ec-user-s" class="muted" style="padding:0 16px"></small>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  const ui0 = sheet.querySelector('#ec-user'), us = sheet.querySelector('#ec-user-s');
  let userOk = true, ut;
  if (ui0) ui0.oninput = () => {
    clearTimeout(ut); const v = ui0.value.trim(); userOk = !v || v === (p.username || '');
    us.textContent = !v ? t('privateNote') : v === (p.username || '') ? '' : t('checking');
    if (!v || v === (p.username || '')) return;
    ut = setTimeout(async () => {
      try { userOk = await tg.checkChatUsername(core, s, p, v); if (ui0.value.trim() === v) us.textContent = userOk ? t('usernameFree', v) : t('usernameTaken'); }
      catch (err) { userOk = false; if (ui0.value.trim() === v) us.textContent = /INVALID/.test(err.message) ? t('usernameInvalid') : friendly(err.message); }
    }, 300);
  };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const title = sheet.querySelector('#ec-title').value.trim(), ab = sheet.querySelector('#ec-about').value.trim(); if (!title) return;
    const un = ui0 ? ui0.value.trim() : (p.username || '');
    if (ui0 && un !== (p.username || '') && !userOk) { toast(us.textContent || t('usernameTaken')); return; }
    $('modal').hidden = true;
    try {
      if (title !== p.name) applyEvents(await tg.editTitle(core, s, p, title));
      if (ab !== (about || '')) await tg.editAbout(core, s, p, ab);
      if (ui0 && un !== (p.username || '')) { await tg.setChatUsername(core, s, p, un); p.username = un; }
      p.name = title; renderChats(); if (st.open === k) renderHead(); showInfo();
    } catch (err) { toast(err.message); }
  };
}

async function showInfo() {
  const k = st.open, p = peer(k), panel = $('info'); panel.hidden = false;
  const d = st.dialogs.get(k);
  const draw = (about = '', common = 0, bday = '') => {
    panel.innerHTML = `<div class="panel" style="position:static"><header><button class="icon" id="info-close">✕</button><b>${t('info')}</b></header>
      <div class="center">${avatar(k, 'big')}<h2>${esc(nameOf(k))}</h2><div class="muted">${esc(ui.statusText(p))}</div></div>
      <div class="sect">${about ? `<div class="item"><span>ℹ</span><span class="k">${esc(about)}<small>${t('bio')}</small></span></div>` : ''}
      ${p?.username ? `<div class="item"><span>@</span><span class="k">${esc(p.username)}<small>${t('username')}</small></span></div>` : ''}
      ${p?.phone ? `<div class="item"><span>☎</span><span class="k">+${esc(p.phone)}<small>${t('phone')}</small></span></div>` : ''}
      ${bday ? `<div class="item"><span>🎂</span><span class="k">${esc(bday)}<small>${t('birthday')}</small></span></div>` : ''}
      ${common ? `<div class="item"><span>👥</span><span class="k">${common} ${ui.plural(common, 'commonP')}</span></div>` : ''}
      ${k !== st.me ? `<label class="item"><span>🔔</span><span class="k">${t('notifications')}</span><input type="checkbox" class="switch" id="info-mute" ${d?.muted ? '' : 'checked'}></label>` : ''}</div>
      ${k[0] === 'u' && k !== st.me && !p?.bot ? `<div class="sect"><button class="item" id="ct-edit"><span>${p?.contact ? '✎' : '＋'}</span><span class="k">${t(p?.contact ? 'editContact' : 'addToContacts')}</span></button>${p?.contact ? `<button class="item danger" id="ct-del"><span>🗑</span><span class="k">${t('deleteContact')}</span></button>` : ''}<button class="item danger" id="ct-block"><span>⛔</span><span class="k" id="ct-block-l">${t(st.blockedSet?.has(k) ? 'unblockUser' : 'blockUser')}</span></button></div>` : ''}</div>`;
    fillAvatars(panel);
    $('info-close').onclick = () => { panel.hidden = true; };
    const mu = $('info-mute'); if (mu) mu.onchange = () => setMuted(k, !mu.checked);
    const ce = $('ct-edit'); if (ce) ce.onclick = () => contactSheet(k);
    const cd = $('ct-del'); if (cd) cd.onclick = async () => { try { await tg.deleteContact(core, s, peer(k)); peer(k).contact = false; showInfo(); } catch (err) { toast(err.message); } };
    const cb = $('ct-block'); if (cb) cb.onclick = async () => {
      const on = !st.blockedSet?.has(k);
      try { await tg.block(core, s, peer(k), on); (st.blockedSet ||= new Set())[on ? 'add' : 'delete'](k); $('ct-block-l').textContent = t(on ? 'unblockUser' : 'blockUser'); toast(t(on ? 'blockUser' : 'unblockUser') + ' ✓'); } catch (err) { toast(err.message); }
    };
  };
  draw();
  if (k[0] !== 'u') {
    try {
      const f = await tg.fullChat(core, s, p); addPeers(f.peers); noteReactions(k, f);
      if (st.open !== k) return;
      draw(f.about, 0);
      if (f.linked && peer(f.linked)) { const lk = document.createElement('div'); lk.className = 'sect'; lk.innerHTML = `<button class="item" id="info-linked"><span>${peer(k)?.broadcast ? '💬' : '📢'}</span><span class="k">${esc(nameOf(f.linked))}<small>${t(peer(k)?.broadcast ? 'discussion' : 'linkedChannel')}</small></span></button>`; panel.querySelector('.panel').append(lk); lk.querySelector('#info-linked').onclick = () => { panel.hidden = true; openChat(f.linked); }; }
      const me = peer(k);
      if (me?.admin) addTimers(panel, k, f);
      if (me?.admin) {
        const adm = document.createElement('div'); adm.className = 'sect';
        adm.innerHTML = `<button class="item" id="adm-edit"><span>✎</span><span class="k">${t('editChat')}</span></button>
          <button class="item" id="adm-link"><span>🔗</span><span class="k">${t('inviteLink')}<small id="adm-link-v"></small></span></button>
          <button class="item" id="adm-add"><span>＋</span><span class="k">${t('addMembers')}</span></button>
          ${me.creator ? `<button class="item danger" id="adm-delete"><span>🗑</span><span class="k">${t(me.broadcast ? 'deleteChannel' : 'deleteGroup')}</span></button>` : ''}
          ${me.broadcast ? `<button class="item" id="adm-disc"><span>💬</span><span class="k">${t('discussion')}<small>${f.linked ? esc(nameOf(f.linked)) : t('none')}</small></span></button>` : ''}
          <button class="item" id="adm-react"><span>❤</span><span class="k">${t('reactionsTitle')}<small>${esc(reactSummary(f))}</small></span></button>
          ${k[0] === 'h' ? `<button class="item" id="adm-log"><span>📜</span><span class="k">${t('recentActions')}</span></button>` : ''}
          ${k[0] === 'h' ? `<button class="item" id="adm-banned"><span>⛔</span><span class="k">${t('removedUsers')}</span></button>` : ''}
          <button class="item" id="adm-links"><span>🔗</span><span class="k">${t('inviteLinks')}</span></button>
          ${k[0] === 'h' ? `<button class="item" id="adm-reqs"><span>🙋</span><span class="k">${t('joinRequests')}<small id="adm-reqs-n">…</small></span></button>` : ''}
          ${me.broadcast ? '' : `<button class="item" id="adm-perm"><span>🔐</span><span class="k">${t('permissions')}<small>${permSummary(me)}</small></span></button>`}`;
        panel.querySelector('.panel').append(adm);
        adm.querySelector('#adm-edit').onclick = () => editChatInfo(k, f.about);
        const pb = adm.querySelector('#adm-perm'); if (pb) pb.onclick = () => permissionsSheet(k);
        adm.querySelector('#adm-links').onclick = () => invitesSheet(k);
        const bb = adm.querySelector('#adm-banned'); if (bb) bb.onclick = () => bannedSheet(k);
        const lb = adm.querySelector('#adm-log'); if (lb) lb.onclick = () => adminLogSheet(k);
        adm.querySelector('#adm-react').onclick = () => reactionsSheet(k, f);
        const db = adm.querySelector('#adm-disc'); if (db) db.onclick = () => discussionSheet(k, f);
        const xb = adm.querySelector('#adm-delete'); if (xb) xb.onclick = () => deleteForAllSheet(k);
        const rb = adm.querySelector('#adm-reqs');
        if (rb) { rb.onclick = () => joinRequestsSheet(k); tg.joinRequests(core, s, me, 1).then((r) => { const n = adm.querySelector('#adm-reqs-n'); if (n) n.textContent = r.count ? String(r.count) : t('none'); }).catch(() => {}); }
        adm.querySelector('#adm-link').onclick = async () => {
          try { const inv = await tg.inviteLink(core, s, me); adm.querySelector('#adm-link-v').textContent = inv.link; try { await globalThis.navigator?.clipboard?.writeText(inv.link); toast(t('linkCopied')); } catch {} } catch (err) { toast(err.message); }
        };
        adm.querySelector('#adm-add').onclick = async () => {
          const ks = (await pickContacts(true, t('addMembers'))).filter((x) => !f.keys.includes(x)); if (!ks.length) return;
          try { await tg.addMembers(core, s, me, ks.map(peer)); toast(t('addMembers') + ' ✓'); showInfo(); } catch (err) { toast(err.message); }
        };
      }
      if (f.keys.length) {
        const sect = document.createElement('div'); sect.className = 'sect';
        const role = (m) => f.roles?.[f.keys.indexOf(m)] || '', iOwn = role(st.me) === 'creator';
        sect.innerHTML = `<h4>${t('membersList')} · ${f.count}</h4>` + f.keys.map((m) => `<div class="row" data-k="${esc(m)}">${avatar(m)}<span class="name">${esc(nameOf(m))}</span><span class="role">${role(m) === 'restricted' ? t('restrictedRole') : role(m) ? esc(f.ranks?.[f.keys.indexOf(m)] || t(role(m) === 'creator' ? 'owner' : 'adminRole')) : ''}${iOwn && m !== st.me ? ` <button class="icon" data-adm="${esc(m)}" title="${t(role(m) === 'admin' ? 'dismissAdmin' : 'makeAdmin')}">${role(m) === 'admin' ? '☆' : '★'}</button>` : ''}</span><span class="sub">${esc(m === st.me ? t('online2') : ui.statusText(peer(m)))}</span>${me?.admin && m !== st.me ? `<span>${k[0] === 'h' && !me.broadcast && (!role(m) || role(m) === 'restricted') ? `<button class="icon" data-restrict="${esc(m)}" aria-label="${t('restrictMember')}">🔒</button>` : ''}<button class="icon danger" data-kick="${esc(m)}" aria-label="${t('removeMember')}">✕</button></span>` : '<span></span>'}</div>`).join('');
        // Search and All / Admins / Bots above the members; a search the loaded list can't answer asks the server.
        sect.querySelector('h4').insertAdjacentHTML('afterend', `<div class="mem-tools"><input id="mem-q" type="search" placeholder="${t('searchMembers')}"><nav class="chips">${['all', 'admins', 'bots'].map((x, i) => `<button data-mf="${x}" class="${i ? '' : 'on'}">${t('mf_' + x)}</button>`).join('')}</nav></div><div id="mem-found"></div>`);
        let mf = 'all';
        const applyMem = () => {
          const q = sect.querySelector('#mem-q').value.trim().toLowerCase();
          let shown = 0;
          for (const r of sect.querySelectorAll('.row[data-k]')) {
            const m = r.dataset.k, pr = peer(m), rl = role(m);
            const kindOk = mf === 'all' || (mf === 'admins' ? rl === 'admin' || rl === 'creator' : !!pr?.bot);
            const qOk = !q || nameOf(m).toLowerCase().includes(q) || (pr?.username || '').toLowerCase().includes(q.replace(/^@/, ''));
            r.hidden = !(kindOk && qOk); if (!r.hidden) shown++;
          }
          const found = sect.querySelector('#mem-found'); found.innerHTML = '';
          clearTimeout(st.memTimer);
          if (q && !shown && k[0] === 'h' && f.count > f.keys.length) st.memTimer = setTimeout(async () => {
            try {
              const r = await tg.searchMembers(core, s, me, q); addPeers(r.peers);
              if (sect.querySelector('#mem-q')?.value.trim().toLowerCase() !== q) return;
              found.innerHTML = r.keys.length ? r.keys.map((m) => `<div class="row" data-found="${esc(m)}">${avatar(m)}<span class="name">${esc(nameOf(m))}</span><span class="role"></span><span class="sub">${esc(ui.statusText(peer(m)))}</span><span></span></div>`).join('') : `<p class="muted" style="padding:0 16px">${t('nothing')}</p>`;
              fillAvatars(found);
              for (const row of found.querySelectorAll('[data-found]')) row.onclick = () => { panel.hidden = true; openChat(row.dataset.found); };
            } catch (err) { found.innerHTML = `<p class="muted" style="padding:0 16px">${esc(friendly(err))}</p>`; }
          }, T.memDelay ?? 300);
        };
        sect.querySelector('#mem-q').oninput = applyMem;
        for (const b of sect.querySelectorAll('[data-mf]')) b.onclick = () => { mf = b.dataset.mf; for (const x of sect.querySelectorAll('[data-mf]')) x.classList.toggle('on', x === b); applyMem(); };
        panel.querySelector('.panel').append(sect); fillAvatars(sect);
        for (const b of sect.querySelectorAll('[data-restrict]')) b.onclick = (e) => { e.stopPropagation(); const m = b.dataset.restrict, i = f.keys.indexOf(m); restrictSheet(me, m, f.roles?.[i] === 'restricted' ? f.rights?.[i] || 0 : 0); };
        for (const r of sect.querySelectorAll('.row')) r.onclick = (e) => { if (e.target.closest('[data-kick], [data-adm], [data-restrict]')) return; if (r.dataset.k !== st.me) { panel.hidden = true; openChat(r.dataset.k); } };
        for (const b of sect.querySelectorAll('[data-adm]')) b.onclick = async (e) => {
          e.stopPropagation(); const m = b.dataset.adm;
          if (k[0] === 'h') { const i = f.keys.indexOf(m); return adminSheet(me, m, role(m) === 'admin', f.rights?.[i] || 0, f.ranks?.[i] || ''); }
          try { await tg.setAdmin(core, s, me, peer(m), role(m) !== 'admin'); toast(t(role(m) === 'admin' ? 'dismissAdmin' : 'makeAdmin') + ' ✓'); showInfo(); } catch (err) { toast(err.message); }
        };
        for (const b of sect.querySelectorAll('[data-kick]')) b.onclick = () => {
          const m = b.dataset.kick;
          const sheet = modal(`<h3>${t('removeMember')}: ${esc(nameOf(m))}</h3><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('removeMember')}</button></div>`);
          sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
          sheet.querySelector('[data-x="ok"]').onclick = async () => { $('modal').hidden = true; try { await tg.removeMember(core, s, me, peer(m)); showInfo(); } catch (err) { toast(err.message); } };
        };
      }
    } catch (err) { console.error(err); }
  }
  if (k[0] === 'u') { try { const f = await tg.fullUser(core, s, k === st.me ? null : p); addPeers(f.peers); if (st.open === k) { (st.blockedSet ||= new Set())[f.blocked ? 'add' : 'delete'](k); draw(f.about, f.common_chats, ui.birthdayText(f.bday_day, f.bday_month, f.bday_year)); if (k !== st.me) addTimers(panel, k, f); } } catch {} }
  if (st.open === k && !panel.hidden) addShared(panel, k);
}

// ---------- forum topics ----------
const topicColor = (c) => `#${((c ?? 0x6FB9F0) >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
/// A forum's topics in place of its messages: the newest activity first; a tap opens the topic.
async function showTopics(k) {
  closePopups();
  if (st.open && st.open !== k && !st.edit) saveDraft(st.open, $('text').value);
  st.open = k; st.topic = null; st.reply = null; st.edit = null; st.selected = null; showBar();
  $('main').classList.add('open'); $('empty').hidden = true; $('chat-head').hidden = false; $('msgs-wrap').hidden = false;
  $('chat-search').hidden = true; $('pinned').hidden = true; $('sched-btn').hidden = true;
  $('composer').hidden = true; $('readonly').hidden = true;
  renderHead(); renderChats(); updateMuteButton();
  $('msgs').innerHTML = `<li class="service">${t('loading')}</li>`;
  try {
    const res = await tg.topics(core, s, peer(k)); addPeers(res.peers);
    if (st.open !== k || st.topic) return;
    (st.topics ||= {})[k] = res;
    for (const m of res.messages) cache(k).byId.set(m.id, m);
    $('sub').textContent = t('topicsN', res.count);
    const top = (tp) => res.messages.find((m) => m.id === tp.top_message);
    $('msgs').innerHTML = (peer(k)?.admin ? `<li class="topic-new"><button id="topic-new">＋ ${t('newTopic')}</button></li>` : '') + res.topics.map((tp) => {
      const m = top(tp), from = m && !m.service ? (m.out ? t('you') : (peer(m.from)?.name || '').split(' ')[0]) : '';
      return `<li class="row topic${tp.pinned ? ' pinned' : ''}" data-topic="${tp.id}"><div class="avatar topic-ic" style="background:${topicColor(tp.icon_color)}">${esc(tp.title[0] || '#')}</div><span class="name">${esc(tp.title)}${tp.closed ? ' 🔒' : ''}${tp.pinned ? ' 📌' : ''}</span><span class="time">${m ? ui.listTime(m.date) : ''}</span><span class="sub">${from ? `<span class="from">${esc(from)}: </span>` : ''}${esc(m ? ui.previewText(m) : '')}</span>${tp.unread ? `<span class="badge">${tp.unread}</span>` : '<span></span>'}</li>`;
    }).join('');
    for (const li of $('msgs').querySelectorAll('[data-topic]')) {
      li.onclick = () => openChat(k, { topic: Number(li.dataset.topic) });
      li.oncontextmenu = (ev) => { ev.preventDefault(); topicMenu(k, res.topics.find((x) => x.id === Number(li.dataset.topic)), ev); };
    }
    const nb = $('topic-new'); if (nb) nb.onclick = () => newTopicSheet(k);
  } catch (err) { $('msgs').innerHTML = `<li class="service">${esc(err.message)}</li>`; }
}
/// Right-click on a topic: rename, pin, close or reopen, delete (admins; the General topic can't be deleted).
function topicMenu(k, tp, ev) {
  if (!tp || !peer(k)?.admin) return;
  const items = [['rename', t('topicRename')], ['pin', tp.pinned ? t('topicUnpin') : t('topicPin')], ['close', tp.closed ? t('topicReopen') : t('topicClose')]];
  if (tp.id !== 1) items.push(['delete', t('topicDelete')]);
  const ctx = $('ctx');
  ctx.innerHTML = items.map(([a, label]) => `<button data-a="${a}" class="${a === 'delete' ? 'danger' : ''}">${esc(label)}</button>`).join('');
  ctx.hidden = false;
  ctx.style.left = Math.min(ev.clientX || 10, (globalThis.innerWidth || 1200) - 260) + 'px'; ctx.style.top = Math.min(ev.clientY || 10, (globalThis.innerHeight || 800) - 220) + 'px';
  for (const btn of ctx.querySelectorAll('[data-a]')) btn.onclick = async () => {
    closePopups();
    const act = btn.dataset.a;
    try {
      if (act === 'rename') return renameTopicSheet(k, tp);
      if (act === 'delete') return deleteTopicSheet(k, tp);
      if (act === 'pin') await tg.pinTopic(core, s, peer(k), tp.id, !tp.pinned);
      if (act === 'close') applyEvents(await tg.editTopic(core, s, peer(k), tp.id, { closed: !tp.closed }));
      showTopics(k);
    } catch (err) { toast(err.message); }
  };
}
function deleteTopicSheet(k, tp) {
  const sheet = modal(`<h3>${esc(t('topicDeleteAsk', tp.title))}</h3><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('topicDelete')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    $('modal').hidden = true;
    try {
      await tg.deleteTopic(core, s, peer(k), tp.id);
      const c = cache(k); for (const [id, m] of c.byId) if (m.topic === tp.id || id === tp.id) c.byId.delete(id);
      showTopics(k);
    } catch (err) { toast(err.message); }
  };
}
function renameTopicSheet(k, tp) {
  const sheet = modal(`<h3>${t('topicRename')}</h3><input id="topic-title" maxlength="128" value="${esc(tp.title)}"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const title = sheet.querySelector('#topic-title').value.trim(); if (!title || title === tp.title) { $('modal').hidden = true; return; }
    $('modal').hidden = true;
    try { applyEvents(await tg.editTopic(core, s, peer(k), tp.id, { title })); showTopics(k); } catch (err) { toast(err.message); }
  };
  sheet.querySelector('#topic-title').focus();
}
function newTopicSheet(k) {
  const sheet = modal(`<h3>${t('newTopic')}</h3><input id="topic-title" maxlength="128" placeholder="${t('topicName')}"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('create')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const title = sheet.querySelector('#topic-title').value.trim(); if (!title) return;
    $('modal').hidden = true;
    try {
      const ev = await tg.createTopic(core, s, peer(k), title); applyEvents(ev);
      const root = ev.events.find((e) => e.msg?.topic)?.msg;
      const res = await tg.topics(core, s, peer(k)); (st.topics ||= {})[k] = res;
      if (root) openChat(k, { topic: root.topic }); else showTopics(k);
    } catch (err) { toast(err.message); }
  };
  sheet.querySelector('#topic-title').focus();
}

// ---------- comments under channel posts ----------
/// The side panel with a post's comments, oldest first, and a field to leave one.
async function showComments(postId) {
  const k = st.open, p = peer(k), panel = $('info'); panel.hidden = false;
  panel.innerHTML = `<div class="panel" style="position:static"><header><button class="icon" id="info-close">✕</button><b>${t('commentsTitle')}</b></header><div class="sect comments-list" id="cm-list">${t('loading')}</div>
    <form id="cm-form" class="cm-form"><input id="cm-text" autocomplete="off" placeholder="${t('leaveComment')}…"><button class="send" aria-label="${t('send')}">➤</button></form></div>`;
  $('info-close').onclick = () => { panel.hidden = true; };
  let group, rootId;
  const draw = async () => {
    const res = await tg.comments(core, s, p, postId, { limit: 100 }); addPeers(res.peers);
    const box = $('cm-list'); if (!box) return;
    const list = [...res.messages].reverse();
    box.innerHTML = list.length ? list.map((c) => `<div class="row comment" data-cid="${c.id}">${avatar(c.from || c.peer)}<span class="name">${esc(c.out ? t('you') : nameOf(c.from || c.peer))}</span><span class="time">${ui.clock(c.date)}</span><span class="sub">${c.text ? ui.richText(c.text, c.entities) : esc(ui.previewText(c))}</span><span></span></div>`).join('') : `<div class="item muted">${t('noComments')}</div>`;
    fillAvatars(box);
    // Keep the post's counter in step with what the group holds.
    const post = cache(k).byId.get(postId); if (post && post.replies !== res.count) { post.replies = res.count; if (st.open === k) renderMessages(st.atBottom); }
  };
  try {
    const d = await tg.discussion(core, s, p, postId); addPeers(d.peers);
    rootId = d.messages[0]?.id; group = peer(d.messages[0]?.peer);
    await draw();
  } catch (err) { const box = $('cm-list'); if (box) box.textContent = err.message; return; }
  $('cm-form').onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('cm-text'), text = inp.value.trim(); if (!text || !group) return;
    inp.value = '';
    try { await tg.sendText(core, s, group, text, { replyTo: rootId }); await draw(); } catch (err) { inp.value = text; toast(err.message); }
  };
}

// ---------- auto-delete and slow mode ----------
const TTL_OPTS = [0, 86400, 604800, 2678400];
const SLOW_OPTS = [0, 10, 30, 60, 300, 900, 3600];
const UNITS = { ru: ['сек', 'мин', 'ч'], uk: ['с', 'хв', 'год'], en: ['s', 'min', 'h'] };
const slowLabel = (sec) => { const [su, mu, hu] = UNITS[prefs.lang] || UNITS.en; return !sec ? t('off') : sec < 60 ? `${sec} ${su}` : sec < 3600 ? `${sec / 60} ${mu}` : `${sec / 3600} ${hu}`; };
/// A sheet with one choice per row; resolves to the chosen value, or undefined when cancelled.
function pickOption(title, hint, opts, current) {
  return new Promise((done) => {
    const sheet = modal(`<h3>${esc(title)}</h3>${hint ? `<p class="muted">${esc(hint)}</p>` : ''}
      ${opts.map(([label, v]) => `<label class="item"><input type="radio" name="pick-opt" value="${v}" ${v === current ? 'checked' : ''}> <span class="k">${esc(label)}</span></label>`).join('')}
      <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
    sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; done(undefined); };
    sheet.querySelector('[data-x="ok"]').onclick = () => { const c = sheet.querySelector('input[name="pick-opt"]:checked'); $('modal').hidden = true; done(c ? Number(c.value) : undefined); };
  });
}
function addTimers(panel, k, f) {
  const p = peer(k), slow = k[0] === 'h' && !p?.broadcast;
  const box = document.createElement('div'); box.className = 'sect';
  box.innerHTML = `<button class="item" id="ttl-btn"><span>⏱</span><span class="k">${t('autoDelete')}<small id="ttl-v">${esc(ui.ttlLabel(f.ttl || 0))}</small></span></button>
    ${slow ? `<button class="item" id="slow-btn"><span>🐢</span><span class="k">${t('slowMode')}<small id="slow-v">${esc(slowLabel(f.slowmode || 0))}</small></span></button>` : ''}`;
  panel.querySelector('.panel').append(box);
  box.querySelector('#ttl-btn').onclick = async () => {
    const v = await pickOption(t('autoDelete'), t('autoDeleteHint'), TTL_OPTS.map((x) => [ui.ttlLabel(x), x]), f.ttl || 0);
    if (v === undefined || v === (f.ttl || 0)) return;
    try { applyEvents(await tg.setAutoDelete(core, s, p || { is_self: true }, v)); f.ttl = v; const n = box.querySelector('#ttl-v'); if (n) n.textContent = ui.ttlLabel(v); } catch (err) { toast(err.message); }
  };
  const sb = box.querySelector('#slow-btn');
  if (sb) sb.onclick = async () => {
    const v = await pickOption(t('slowMode'), t('slowModeHint'), SLOW_OPTS.map((x) => [slowLabel(x), x]), f.slowmode || 0);
    if (v === undefined || v === (f.slowmode || 0)) return;
    try { await tg.setSlowMode(core, s, p, v); f.slowmode = v; const n = box.querySelector('#slow-v'); if (n) n.textContent = slowLabel(v); } catch (err) { toast(err.message); }
  };
  if (k[0] !== 'u') addChatToggles(panel, k, f);
}
/// Switches for a group or channel: restrict saving content, sign messages (channels), history for new members (supergroups).
function addChatToggles(panel, k, f) {
  const p = peer(k), mega = k[0] === 'h' && !p.broadcast;
  const box = document.createElement('div'); box.className = 'sect';
  const sw = (id, label, note, on) => `<label class="item"><span class="k">${label}<small>${note}</small></span><input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></label>`;
  box.innerHTML = sw('tg-nofwd', t('restrictSaving'), t('restrictSavingNote'), p.noforwards)
    + (p.broadcast ? sw('tg-sign', t('signMessages'), t('signMessagesNote'), p.signatures) : '')
    + (mega ? sw('tg-history', t('historyNew'), t('historyNewNote'), !f.hidden_prehistory) : '')
    + (!p.broadcast && (mega || p.creator) ? sw('tg-forum', t('topicsOn'), t(mega ? 'topicsOnNote' : 'topicsUpgradeNote'), !!p.forum) : '');
  panel.querySelector('.panel').append(box);
  const wireSw = (id, run) => { const b = box.querySelector('#' + id); if (!b) return; b.onchange = async () => { b.disabled = true; try { const ev = await run(b.checked); if (ev?.peers) addPeers(ev.peers); } catch (err) { b.checked = !b.checked; toast(err.message); } b.disabled = false; }; };
  wireSw('tg-nofwd', async (on) => { const ev = await tg.setNoForwards(core, s, p, on); peer(k).noforwards = on; return ev; });
  wireSw('tg-sign', async (on) => { const ev = await tg.setSignatures(core, s, p, on); peer(k).signatures = on; return ev; });
  wireSw('tg-history', async (visible) => { const ev = await tg.setPrehistoryHidden(core, s, p, !visible); f.hidden_prehistory = !visible; return ev; });
  wireSw('tg-forum', async (on) => {
    let target = p, key = k;
    if (!mega) { // topics need a supergroup: upgrade this group first, as Telegram does
      const up = await tg.upgradeGroup(core, s, p); addPeers(up.peers || []);
      if (!up.peer) throw new Error('CHAT_NOT_MEGAGROUP');
      target = peer(up.peer.key) || up.peer; key = up.peer.key;
      const d = st.dialogs.get(k); if (d) { st.dialogs.delete(k); st.dialogs.set(key, { ...d, peer: key, top: null, top_message: 0, unread: 0 }); }
    }
    const ev = await tg.setForum(core, s, target, on); addPeers(ev.peers || []); peer(key).forum = on;
    $('info').hidden = true; renderChats(); openChat(key);
    return ev;
  });
}

// ---------- shared media in the info panel ----------
const SHARED = ['media', 'files', 'links', 'voice'];
function addShared(panel, k, what = 'media') {
  let sect = panel.querySelector('.shared');
  if (!sect) { sect = document.createElement('div'); sect.className = 'sect shared'; panel.querySelector('.panel').append(sect); }
  sect.innerHTML = `<nav class="tabs">${SHARED.map((x) => `<button data-sh="${x}" class="${x === what ? 'on' : ''}">${t('sh_' + x)}</button>`).join('')}</nav><div class="sh-body">${t('loading')}</div>`;
  for (const b of sect.querySelectorAll('[data-sh]')) b.onclick = () => addShared(panel, k, b.dataset.sh);
  tg.sharedMedia(core, s, peer(k) || { is_self: true }, what).then((r) => {
    addPeers(r.peers);
    const body = sect.querySelector('.sh-body'); if (!body || st.open !== k) return;
    const list = r.messages.filter((m) => m.media || what === 'links');
    if (!list.length) { body.innerHTML = `<div class="item muted">${t('nothing')}</div>`; return; }
    if (what === 'media') {
      body.innerHTML = `<div class="sh-grid">${list.map((m) => `<button class="sh-cell" data-jump="${m.id}">${m.media.type === 'doc' ? `<span class="dur">${ui.duration(m.media.duration || 0)}</span>` : ''}</button>`).join('')}</div>`;
      list.forEach((m, i) => {
        const cell = body.querySelectorAll('.sh-cell')[i], md = m.media;
        const load = md.type === 'photo' ? media.photo(md) : md.size_type ? media.document(md, md.size_type) : null;
        load?.then((bytes) => { if (cell.isConnected) cell.style.backgroundImage = `url(${URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))})`; }).catch(() => {});
      });
    } else if (what === 'links') {
      body.innerHTML = list.map((m) => {
        const url = (m.media?.url || (/https?:\/\/\S+/.exec(m.text || '') || [''])[0]), safe = /^https?:\/\//i.test(url) ? url : '';
        return `<div class="item"><span>🔗</span><span class="k">${esc(m.media?.title || m.text || url)}<small>${safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${esc(safe)}</a>` : ''}</small></span><button class="icon" data-jump="${m.id}">›</button></div>`;
      }).join('');
    } else {
      body.innerHTML = list.map((m) => `<button class="item" data-jump="${m.id}"><span>${what === 'voice' ? '🎤' : '📄'}</span><span class="k">${esc(what === 'voice' ? `${nameOf(m.from || k)} · ${ui.duration(m.media.duration || 0)}` : m.media.name || ui.mediaLabel(m.media))}<small>${esc(ui.size(m.media.bytes || 0))} · ${esc(ui.dayLabel(m.date))}</small></span></button>`).join('');
    }
    for (const b of body.querySelectorAll('[data-jump]')) b.onclick = () => { panel.hidden = true; jumpTo(Number(b.dataset.jump)); };
  }).catch((err) => { const body = sect.querySelector('.sh-body'); if (body) body.textContent = err.message; });
}
async function setMuted(k, on) {
  const d = st.dialogs.get(k);
  try { await tg.mute(core, s, peer(k), on ? 2147483647 : 0); if (d) { d.muted = on; d.mute_set = true; d.mute_until = on ? 2147483647 : 0; } renderChats(); updateMuteButton(); toast(on ? t('mute') : t('unmute')); } catch (err) { toast(err.message); }
}
/// The active sessions with Terminate buttons, into the page's #sess box.
async function fillSessions(el, page) {
    const alive = () => !!el.querySelector('#sess');
    const list = await tg.sessions(core, s);
    const date = (u) => ui.listTime(u);
    if (!alive()) return; // the page changed while loading
    el.querySelector('#sess').innerHTML = list.map((x) => `<div class="item"><span>${x.current ? '💻' : '📱'}</span><span class="k">${esc(x.app)}<small>${esc(x.device)}, ${esc(x.platform)} · ${esc(x.ip)} ${esc(x.country)}</small><small>${x.current ? t('thisDevice') : date(x.active)}</small></span>${x.current ? '' : `<button class="danger" data-h="${x.hash}">${t('terminate')}</button>`}</div>`).join('');
    for (const b of el.querySelectorAll('[data-h]')) b.onclick = async () => { try { await tg.endSession(core, s, b.dataset.h); showSettings(page); } catch (err) { toast(err.message); } };
    if (list.some((x) => !x.current)) {
      const end = document.createElement('button'); end.className = 'item danger'; end.id = 'end-others'; end.innerHTML = `<span>✋</span><span class="k">${t('endOthers')}</span>`;
      el.querySelector('#sess').prepend(end);
      end.onclick = () => {
        const sheet = modal(`<h3>${t('endOthersAsk')}</h3><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('terminate')}</button></div>`);
        sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
        sheet.querySelector('[data-x="ok"]').onclick = async () => { $('modal').hidden = true; try { await tg.endOtherSessions(core, s); toast(t('othersEnded')); showSettings(page); } catch (err) { toast(err.message); } };
      };
    }
}
const autoKind = (kk) => ({ photo: true, video: true, ...(prefs.auto?.[kk] || {}) });
/// "3 exceptions" under a kind's switch: chats of that kind with their own setting that differs.
function scopeNote(i) {
  const on = !(st.scopes[i].mute_until > Date.now() / 1000);
  const n = [...st.dialogs.values()].filter((d) => d.mute_set && scopeOf(d.peer) === i && (d.mute_until > Date.now() / 1000) === on).length;
  return n ? t('exceptions', n) : (on ? t('on') : t('off'));
}
function updateMuteButton() { const d = st.dialogs.get(st.open); $('mute-btn').disabled = topicClosed(st.open) || textBanned(st.open); $('mute-btn').textContent = topicClosed(st.open) ? t('topicClosedNote') : textBanned(st.open) ? t('writingOff') : peer(st.open)?.left ? t(peer(st.open).broadcast ? 'joinChannel' : 'joinGroup') : d?.muted ? t('unmute') : t('mute'); }

// ---------- bot buttons ----------
function openLinkAsk(url) {
  const safe = /^https?:\/\//i.test(url) ? url : '';
  if (!safe) { toast(t('badLink')); return; }
  const sheet = modal(`<h3>${t('openLink')}</h3><p class="wrap">${esc(safe)}</p><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('open')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; st.lastOpened = safe; globalThis.open?.(safe, '_blank', 'noopener,noreferrer'); };
}
async function pressButton(id, b) {
  const k = st.open, kind = b.dataset.kb;
  if (kind === 'url') openLinkAsk(b.dataset.kbu);
  else if (kind === 'copy') { try { await globalThis.navigator?.clipboard?.writeText(b.dataset.kbu); } catch {} st.lastCopied = b.dataset.kbu; toast(t('copied')); }
  else if (kind === 'callback') {
    b.classList.add('busy');
    try {
      const a = await tg.botCallback(core, s, peer(k), id, b.dataset.kbd);
      if (a.url) openLinkAsk(a.url);
      else if (a.message && a.alert) { const sheet = modal(`<p class="wrap">${esc(a.message)}</p><div class="actions"><button data-x="ok">OK</button></div>`); sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; }; }
      else if (a.message) toast(a.message);
    } catch (err) { toast(err.message); } finally { b.classList.remove('busy'); }
  } else toast(t('unsupportedButton'));
}
/// A bot's reply keyboard: the newest message with one, shown above the composer; a button sends its text.
function renderReplyKeyboard(k, list) {
  const box = $('reply-kb'); if (!box) return;
  const m = [...list].reverse().find((x) => !x.out && x.buttons?.length && x.buttons[0][0]?.kind === 'reply');
  if (!m || st.kbHidden?.[k] === m.id) { box.hidden = true; box.innerHTML = ''; $('kb-toggle').hidden = !m; return; }
  box.hidden = false; $('kb-toggle').hidden = false;
  box.innerHTML = m.buttons.map((row) => `<div class="kb-row">${row.map((b) => `<button type="button">${esc(b.text)}</button>`).join('')}</div>`).join('');
  for (const b of box.querySelectorAll('button')) b.onclick = () => { $('text').value = b.textContent; send(); };
}

// ---------- scheduled messages ----------
async function loadScheduled(k) {
  try { const r = await tg.scheduled(core, s, peer(k) || { is_self: true }); addPeers(r.peers); st.sched[k] = r.messages; if (st.open === k) { $('sched-btn').hidden = !r.messages.length; $('sched-btn').title = `${t('scheduled')}: ${r.messages.length}`; } return r.messages; }
  catch { return []; }
}
function scheduleSend() {
  const k = st.open, raw = $('text').value.trim(); if (!k || !raw) return;
  const d = new Date(Date.now() + 3600e3), pad = (n) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sheet = modal(`<h3>${t('sendLater')}</h3><input type="datetime-local" id="sch-at" value="${local}"><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('schedule')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const at = new Date(sheet.querySelector('#sch-at').value).getTime() / 1000;
    if (!(at > Date.now() / 1000 + 10)) { toast(t('pickLater')); return; }
    $('modal').hidden = true;
    const { text, entities } = ui.parseMarkdown(raw);
    try {
      await tg.sendScheduled(core, s, peer(k) || { is_self: true }, text, at, { replyTo: replyTarget(), entities });
      $('text').value = ''; grow(); saveDraft(k, ''); st.reply = null; showBar();
      toast(`${t('scheduledFor')} ${ui.dayLabel(at)} ${ui.clock(at)}`); await loadScheduled(k);
    } catch (err) { toast(err.message); }
  };
}
async function showScheduled() {
  const k = st.open, list = await loadScheduled(k);
  const sheet = modal(`<h3>${t('scheduled')}</h3><ul class="pick-list">${list.map((m) => `<li class="row sched" data-id="${m.id}"><span class="k"><b>${esc(ui.dayLabel(m.date))} ${esc(ui.clock(m.date))}</b><span>${esc(ui.previewText(m))}</span></span>
    <button data-now="${m.id}">${t('sendNow')}</button><button class="danger" data-del="${m.id}">🗑</button></li>`).join('') || `<li class="muted">${t('nothing')}</li>`}</ul><div class="actions"><button data-x="cancel">${t('close')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  for (const b of sheet.querySelectorAll('[data-now]')) b.onclick = async () => { try { applyEvents(await tg.sendScheduledNow(core, s, peer(k) || { is_self: true }, [Number(b.dataset.now)])); showScheduled(); } catch (err) { toast(err.message); } };
  for (const b of sheet.querySelectorAll('[data-del]')) b.onclick = async () => { try { await tg.deleteScheduled(core, s, peer(k) || { is_self: true }, [Number(b.dataset.del)]); showScheduled(); } catch (err) { toast(err.message); } };
}

// ---------- @ mentions ----------
async function members(k) {
  if (st.members?.[k]) return st.members[k];
  const f = await tg.fullChat(core, s, peer(k)); addPeers(f.peers);
  (st.members ||= {})[k] = f.keys.filter((x) => x !== st.me);
  return st.members[k];
}
/// A link in the field: a bar above it says a preview will be sent, with ✕ to send without one.
const URL_RE = /https?:\/\/[^\s]+/i;
function linkBar() {
  const url = $('text').value.match(URL_RE)?.[0], bar = $('link-bar');
  if (!url || st.edit || st.noPreview === url) { bar.hidden = true; return; }
  bar.querySelector('b').textContent = t('linkPreview'); bar.querySelector('span').textContent = url; bar.hidden = false;
}
/// One emoji alone in the field: stickers for it above the field, as in Telegram (Settings > Stickers can turn this off).
const ONE_EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\u200D(?:\p{Extended_Pictographic})\uFE0F?|\p{Emoji_Modifier})*$/u;
async function suggestStickers() {
  const box = $('sticker-suggest'), v = $('text').value.trim();
  if (!prefs.suggestStickers || !ONE_EMOJI.test(v) || st.edit || !st.open || !canWrite(st.open)) { box.hidden = true; return; }
  const ask = (st.stickerAsk = v);
  let list = (st.stickerCache ||= new Map()).get(v);
  if (!list) { try { list = await tg.stickersFor(core, s, v); st.stickerCache.set(v, list); } catch { list = []; } }
  if (st.stickerAsk !== ask || $('text').value.trim() !== v) return;
  box.innerHTML = '';
  for (const st0 of list.slice(0, 20)) box.append(stickerButton(st0, () => { box.hidden = true; $('text').value = ''; grow(); updateSendButton(); sendSticker(st0); }));
  box.hidden = !list.length;
}
async function mentionPicker() {
  const ta = $('text'), pop = $('mention-pop'), k = st.open;
  const before = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
  const m = /(^|\s)@([\p{L}\p{N}_]*)$/u.exec(before);
  if (!k || k[0] === 'u' || !m) { pop.hidden = true; return; }
  const q = m[2].toLowerCase();
  let list; try { list = await members(k); } catch { pop.hidden = true; return; }
  const hits = list.filter((x) => { const p = peer(x); return (p?.username || '').toLowerCase().startsWith(q) || nameOf(x).toLowerCase().split(/\s+/).some((w) => w.startsWith(q)); }).slice(0, 6);
  if (!hits.length) { pop.hidden = true; return; }
  pop.innerHTML = hits.map((x) => `<div class="row" data-k="${esc(x)}">${avatar(x)}<span class="name">${esc(nameOf(x))}</span><span></span><span class="sub">${peer(x)?.username ? '@' + esc(peer(x).username) : ''}</span><span></span></div>`).join('');
  pop.hidden = false; fillAvatars(pop);
  for (const r of pop.querySelectorAll('.row')) r.onmousedown = r.onclick = (e) => {
    e.preventDefault();
    const p = peer(r.dataset.k), at = before.length - m[2].length - 1;
    const ins = p.username ? `@${p.username} ` : `[${nameOf(r.dataset.k)}](tg://user?id=${p.id}) `;
    ta.value = ta.value.slice(0, at) + ins + ta.value.slice(before.length);
    const pos = at + ins.length; ta.setSelectionRange?.(pos, pos); pop.hidden = true; ta.focus(); grow();
  };
}
// ---------- inline bots: "@gif cats" ----------
const INLINE_RE = /^@([a-zA-Z][\w]{2,31})\s([\s\S]*)$/;
async function inlineBot(name) {
  const c = (st.inlineBots ||= {}); if (name in c) return c[name];
  try { const r = await tg.resolveUsername(core, s, name); addPeers(r.peers); const p = peer(r.results[0]); return (c[name] = p?.bot && p.inline ? p : null); } catch { return (c[name] = null); }
}
async function inlinePicker() {
  const box = $('inline-pop'), v = $('text').value, m = INLINE_RE.exec(v), k = st.open;
  if (!m || !k || !canWrite(k) || st.edit) { box.hidden = true; return; }
  clearTimeout(st.inlineTimer);
  st.inlineTimer = setTimeout(async () => {
    const bot = await inlineBot(m[1]); if (!bot || $('text').value !== v) { if (!bot) box.hidden = true; return; }
    let r; try { r = await tg.inlineResults(core, s, bot, peer(k) || { is_self: true }, m[2]); } catch (err) { box.hidden = true; return; }
    if ($('text').value !== v || st.open !== k) return;
    box.innerHTML = r.results.map((x) => x.media ? `<button class="inl media" data-r="${esc(x.id)}" title="${esc(x.title)}"></button>` : `<button class="inl" data-r="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.description)}</small></button>`).join('');
    box.hidden = !r.results.length;
    for (const b of box.querySelectorAll('[data-r]')) {
      const res = r.results.find((x) => x.id === b.dataset.r);
      if (res.media?.type === 'photo') media.photo(res.media).then((bytes) => { b.innerHTML = `<img src="${URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))}" alt="">`; }).catch(() => {});
      b.onclick = async () => {
        box.hidden = true; $('text').value = ''; grow(); updateSendButton();
        const replyTo = replyTarget(); st.reply = null; showBar();
        try { applyEvents(await tg.sendInline(core, s, peer(k) || { is_self: true }, r.query_id, res.id, { replyTo })); } catch (err) { toast(err.message); }
      };
    }
  }, 300);
}

// ---------- bots: commands and the start card ----------
/// A bot's description and commands, read once per bot.
async function botInfo(k) {
  if ((st.bots ||= {})[k]) return st.bots[k];
  const f = await tg.fullUser(core, s, peer(k)); addPeers(f.peers);
  return (st.bots[k] = { about: f.bot_about || '', commands: f.commands || [] });
}
/// "/" at the start of the field in a bot chat: the bot's commands to pick; a pick sends it.
async function commandPicker() {
  const ta = $('text'), pop = $('mention-pop'), k = st.open, v = ta.value;
  if (!k || !peer(k)?.bot || !/^\/[\w]*$/.test(v)) { if (pop.dataset.kind === 'cmd') pop.hidden = true; return; }
  let info; try { info = await botInfo(k); } catch { return; }
  if (ta.value !== v || st.open !== k) return;
  const q = v.slice(1).toLowerCase(), hits = info.commands.filter((c) => c.command.toLowerCase().startsWith(q));
  if (!hits.length) { pop.hidden = true; return; }
  pop.dataset.kind = 'cmd';
  pop.innerHTML = hits.map((c) => `<div class="row cmd" data-cmd="${esc(c.command)}">${avatar(k)}<span class="name">/${esc(c.command)}</span><span></span><span class="sub">${esc(c.description)}</span><span></span></div>`).join('');
  pop.hidden = false; fillAvatars(pop);
  for (const r of pop.querySelectorAll('[data-cmd]')) r.onmousedown = r.onclick = (e) => { e.preventDefault(); pop.hidden = true; ta.value = '/' + r.dataset.cmd; send(); };
}
/// An empty chat with a bot: what it does and a Start button that sends /start.
async function botStartCard(k) {
  let info; try { info = await botInfo(k); } catch { return; }
  if (st.open !== k || sorted(k).length) return;
  $('msgs').innerHTML = `<li class="bot-start"><div class="card"><b>${t('botWhat')}</b><p>${esc(info.about || '')}</p></div></li>`;
  const bar = $('bot-start'); bar.hidden = false; $('composer').hidden = true;
  bar.querySelector('button').onclick = () => { bar.hidden = true; $('composer').hidden = !canWrite(k); $('text').value = '/start'; send(); };
}
/// Opens a chat by its username (a t.me link or an @mention), at a message when one is given.
async function openUsername(name, msgId = 0) {
  const known = [...st.peers.values()].find((p) => p.username?.toLowerCase() === name.toLowerCase());
  try {
    let k = known?.key;
    if (!k) { const r = await tg.resolveUsername(core, s, name); addPeers(r.peers); k = r.results[0]; }
    if (!k) return toast(t('nothing'));
    $('info').hidden = true;
    await openChat(k, msgId ? { around: msgId } : {});
  } catch (err) { toast(/USERNAME_NOT_OCCUPIED|USERNAME_INVALID/.test(err.message) ? t('noSuchUser') : err.message); }
}
/// A t.me link that opens inside the app: a chat, a post, a sticker set. Anything else returns false.
function openTmeLink(href) {
  let u; try { u = new URL(href); } catch { return false; }
  if (!/^(www\.)?(t\.me|telegram\.me)$/i.test(u.hostname)) return false;
  const [a, b, c] = u.pathname.split('/').filter(Boolean);
  if (!a || a.startsWith('+') || /^(joinchat|addlist|share|proxy|socks|login|setlanguage|invoice|boost)$/i.test(a)) return false;
  if (a === 'addstickers' && b) { showStickerSet({ name: b }); return true; }
  if (a === 'c' && /^\d+$/.test(b || '')) { const k = 'h' + b; if (!peer(k)) return false; openChat(k, /^\d+$/.test(c || '') ? { around: Number(c) } : {}); return true; }
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(a)) return false;
  openUsername(a, /^\d+$/.test(b || '') ? Number(b) : 0);
  return true;
}
async function joinOpen() {
  const k = st.open, p = peer(k); if (!p) return;
  try {
    const ev = await tg.join(core, s, p); applyEvents(ev); addPeers(ev.peers);
    await loadDialogs(0);
    $('composer').hidden = !canWrite(k); $('readonly').hidden = canWrite(k); updateMuteButton(); renderHead();
    toast(t(p.broadcast ? 'joinedChannel' : 'joinedGroup'));
  } catch (err) { toast(err.message); }
}
function onMentionClick(el) {
  if (el.dataset.peer) { if (peer(el.dataset.peer)) openChat(el.dataset.peer); return; }
  if (el.dataset.user) { openUsername(el.dataset.user); return; }
  if (el.dataset.tag) { $('search').value = el.dataset.tag; runSearch(el.dataset.tag); }
}
function muteMenu(k, x, y) {
  const d = st.dialogs.get(k), ctx = $('ctx');
  const opts = [['mute1h', 3600], ['mute8h', 8 * 3600], ['mute2d', 2 * 86400], ['muteForever', 0]];
  ctx.innerHTML = (d?.muted ? `<button data-m="-1">🔔 ${t('unmute')}</button>` : '') + opts.map(([l, sec]) => `<button data-m="${sec}">🔕 ${t(l)}</button>`).join('');
  ctx.hidden = false; ctx.style.left = x + 'px'; ctx.style.top = y + 'px';
  for (const b of ctx.querySelectorAll('[data-m]')) b.onclick = async () => {
    closePopups(); const sec = Number(b.dataset.m);
    try {
      const until = sec < 0 ? 0 : sec === 0 ? 2147483647 : Math.floor(Date.now() / 1000) + sec;
      await tg.mute(core, s, peer(k), until);
      if (d) { d.mute_set = true; d.mute_until = until; d.muted = sec >= 0; d.muteUntil = sec > 0 ? Date.now() + sec * 1000 : 0; } renderChats(); updateMuteButton(); toast(t(sec < 0 ? 'unmute' : opts.find((o) => o[1] === sec)[0]));
    } catch (err) { toast(err.message); }
  };
}

// ---------- chat list menu ----------
function chatCtx(k, x, y) {
  const d = st.dialogs.get(k); if (!d) return;
  const p = peer(k) || { is_self: true };
  const items = [
    [d.pinned ? 'unpin' : 'pin', '📌', async () => { await tg.pinChat(core, s, p, !d.pinned); d.pinned = !d.pinned; }],
    [d.unread ? 'markRead' : 'markUnread', '✓', async () => { if (d.unread) { await tg.readHistory(core, s, p, d.top_message); d.unread = 0; d.mentions = 0; } else { await tg.markUnread(core, s, p, true); d.unread = Math.max(1, d.unread); } }],
    ...(k !== st.me ? [[d.muted ? 'unmute' : 'mute', '🔔', () => d.muted ? setMuted(k, false) : muteMenu(k, Number(ctx.style.left.replace('px', '')) || 10, Number(ctx.style.top.replace('px', '')) || 10)]] : []),
    ...(k !== st.me ? [[d.folder === 1 ? 'fromArchive' : 'toArchive', '🗄', async () => { await tg.archiveChat(core, s, p, d.folder !== 1); d.folder = d.folder === 1 ? 0 : 1; st.folderCount[1] = [...st.dialogs.values()].filter((z) => z.folder === 1).length; }]] : []),
    ...(st.filters.length ? [['addToFolder', '🗂', () => folderPicker(k)]] : []),
    ...(peer(k)?.broadcast ? [] : [['clearHistory', '🧹', () => confirmClearHistory(k)]]),
    [k[0] === 'u' ? 'deleteChat' : 'leave', '🗑', () => confirmDeleteChat(k)],
  ];
  const ctx = $('ctx');
  ctx.innerHTML = items.map(([a, i]) => `<button data-a="${a}" class="${a === 'deleteChat' || a === 'leave' ? 'danger' : ''}">${i} ${t(a)}</button>`).join('');
  ctx.hidden = false;
  ctx.style.left = Math.min(x, (globalThis.innerWidth || 1200) - 260) + 'px'; ctx.style.top = Math.min(y, (globalThis.innerHeight || 800) - 280) + 'px';
  for (const b of ctx.querySelectorAll('[data-a]')) b.onclick = async () => {
    closePopups();
    const item = items.find(([a]) => a === b.dataset.a);
    try { await item[2](); renderChats(); } catch (err) { toast(err.message); }
  };
}
/// Puts a chat into chat folders (or takes it out) by ticking them, as Telegram's "Add to folder".
function folderPicker(k) {
  const inF = (f) => f.include.includes(k === st.me ? 'self' : k) || f.pinned.includes(k === st.me ? 'self' : k);
  const sheet = modal(`<h3>${t('addToFolder')}: ${esc(nameOf(k))}</h3><div class="sect">${st.filters.map((f) => `<label class="item"><span>${esc(f.emoticon || '🗂')}</span><span class="k">${esc(f.title)}</span><input type="checkbox" class="switch" data-folder="${f.id}" ${inF(f) ? 'checked' : ''}></label>`).join('')}</div>
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    $('modal').hidden = true;
    const self = k === st.me ? 'self' : k, ref = (x) => x === 'self' || x === st.me ? { is_self: true } : peer(x);
    try {
      for (const b of sheet.querySelectorAll('[data-folder]')) {
        const f = st.filters.find((x) => x.id === Number(b.dataset.folder)); if (!f || b.checked === inF(f)) continue;
        const include = b.checked ? [...f.include, self] : f.include.filter((x) => x !== self);
        const pinned = b.checked ? f.pinned : f.pinned.filter((x) => x !== self);
        const exclude = f.exclude.filter((x) => x !== self);
        if (!b.checked && !include.length && !pinned.length && !['contacts', 'non_contacts', 'groups', 'broadcasts', 'bots'].some((x) => f[x])) { toast(t('folderEmpty')); continue; }
        await tg.saveFilter(core, s, f.id, { ...f, include: include.map(ref).filter(Boolean), exclude: exclude.map(ref).filter(Boolean), pinned: pinned.map(ref).filter(Boolean) });
      }
      st.filters = await tg.dialogFilters(core, s); renderFolders(); renderChats();
    } catch (err) { toast(err.message); }
  };
}
/// Clears a chat but keeps it in the list; in a private chat optionally for the other side too, in a supergroup I run for everyone.
function confirmClearHistory(k) {
  const p = peer(k) || { is_self: true }, d = st.dialogs.get(k);
  const both = k[0] === 'u' && k !== st.me, all = k[0] === 'h' && p.admin;
  const sheet = modal(`<h3>${t('clearHistory')}: ${esc(nameOf(k))}</h3><p>${t('clearHistoryNote')}</p>
    ${both ? `<label class="item"><input type="checkbox" id="clear-both" class="switch"> ${t('alsoFor')} ${esc(nameOf(k))}</label>` : ''}${all ? `<label class="item"><input type="checkbox" id="clear-all" class="switch"> ${t('clearForAll')}</label>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('clearHistory')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const revoke = !!(sheet.querySelector('#clear-both')?.checked || sheet.querySelector('#clear-all')?.checked); $('modal').hidden = true;
    try {
      await tg.clearHistory(core, s, p, { revoke, maxId: d?.top_message || 0 });
      const c = cache(k); c.byId.clear(); c.all = true;
      if (d) { d.top = null; d.unread = 0; d.mentions = 0; }
      if (st.open === k) renderMessages(true);
      renderChats();
    } catch (err) { toast(err.message); }
  };
}
function confirmDeleteChat(k) {
  const user = k[0] === 'u' && k !== st.me;
  const sheet = modal(`<h3>${t(k[0] === 'u' ? 'deleteChat' : 'leave')}: ${esc(nameOf(k))}</h3>${user ? `<label class="item"><input type="checkbox" id="revoke-chat" class="switch"> ${t('alsoFor')} ${esc(nameOf(k))}</label>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t(k[0] === 'u' ? 'deleteChat' : 'leave')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const revoke = !!sheet.querySelector('#revoke-chat')?.checked; $('modal').hidden = true;
    try {
      await tg.deleteChat(core, s, peer(k) || { is_self: true }, revoke);
      st.dialogs.delete(k); st.msgs.delete(k);
      if (st.open === k) { st.open = null; $('chat-head').hidden = true; $('msgs-wrap').hidden = true; $('composer').hidden = true; $('readonly').hidden = true; $('pinned').hidden = true; $('empty').hidden = false; }
      renderChats();
    } catch (err) { toast(err.message); }
  };
}

// ---------- selecting several messages ----------
function startSelect(id) {
  st.selected = new Set([id]); $('msgs').classList.add('selecting'); updateSelect();
}
function updateSelect() {
  const on = !!st.selected?.size;
  $('select-bar').hidden = !on; $('sel-fwd').hidden = !!peer(st.open)?.noforwards;
  for (const li of $('msgs').querySelectorAll('.msg')) li.classList.toggle('selected', !!st.selected?.has(Number(li.dataset.id)));
  if (on) $('select-n').textContent = `${st.selected.size} ${t('selected')}`;
  else { st.selected = null; $('msgs').classList.remove('selecting'); }
}
async function deleteSelected() {
  const ids = [...st.selected], k = st.open;
  const own = ids.every((id) => cache(k).byId.get(id)?.out);
  const both = own && (k[0] === 'u' && k !== st.me || k[0] === 'c');
  const sheet = modal(`<h3>${t('del')}: ${ids.length}</h3>${both ? `<label class="item"><input type="checkbox" id="revoke" class="switch" checked> ${t('delAll')}</label>` : ''}
    <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('del')}</button></div>`);
  sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
  sheet.querySelector('[data-x="ok"]').onclick = async () => {
    const revoke = sheet.querySelector('#revoke')?.checked ?? false; $('modal').hidden = true;
    try { await tg.deleteMessages(core, s, peer(k) || { is_self: true }, ids, revoke); st.selected = null; updateSelect(); removeMessages(k, ids); } catch (err) { toast(err.message); }
  };
}

// ---------- GIFs ----------
async function saveGifFrom(id) {
  const md = cache(st.open).byId.get(id)?.media; if (!md) return;
  try { await tg.saveGif(core, s, md); delete $('gif-grid').dataset.loaded; toast(t('gifSaved')); } catch (err) { toast(err.message); }
}
async function showGifs() {
  const grid = $('gif-grid');
  if (grid.dataset.loaded) return;
  grid.dataset.loaded = '1'; grid.textContent = t('loading');
  try {
    const gifs = await tg.savedGifs(core, s);
    grid.innerHTML = gifs.length ? '' : t('nothing');
    for (const g of gifs) {
      const b = document.createElement('button'); b.textContent = 'GIF';
      b.onclick = async () => { closePopups(); try { applyEvents(await tg.sendDocument(core, s, peer(st.open) || { is_self: true }, g, { replyTo: replyTarget() })); st.reply = null; showBar(); } catch (err) { toast(err.message); } };
      b.oncontextmenu = async (e) => { e.preventDefault(); try { await tg.saveGif(core, s, g, true); b.remove(); toast(t('removeGif')); } catch (err) { toast(err.message); } };
      grid.append(b);
      media.document(g).then((bytes) => { b.innerHTML = `<video src="${URL.createObjectURL(new Blob([bytes], { type: g.mime || 'video/mp4' }))}" autoplay loop muted playsinline></video>`; }).catch(() => {});
    }
  } catch (err) { grid.textContent = err.message; delete grid.dataset.loaded; }
}

// ---------- voice messages ----------
function updateSendButton() { const has = !!$('text').value.trim() || !!st.edit; $('send').hidden = !has; $('mic').hidden = has; }
async function toggleRecording() {
  if (st.rec) { const r = st.rec; st.rec = null; r.cancel = false; r.recorder.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast(t('micDenied')); return; }
  const type = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm'].find((x) => globalThis.MediaRecorder?.isTypeSupported?.(x)) || '';
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const chunks = [], started = Date.now(), k = st.open, rec = { recorder, cancel: true };
  st.rec = rec;
  // The other side sees "recording a voice message…" while the mic is on (Telegram repeats it every few seconds).
  const say = () => { if (st.rec === rec && k !== st.me) tg.chatAction(core, s, peer(k) || { is_self: true }, 'voice').catch(() => {}); };
  say(); rec.actionTimer = setInterval(say, 5000);
  recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  recorder.onstop = async () => {
    clearInterval(rec.actionTimer);
    for (const tr of stream.getTracks?.() || []) tr.stop();
    $('mic').classList.remove('rec'); $('text').placeholder = t('message');
    if (rec.cancel || !chunks.length) return;
    const mime = (recorder.mimeType || type || 'audio/ogg').split(';')[0];
    const blob = new Blob(chunks, { type: mime });
    const bytes = new Uint8Array(await (blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer()));
    try { applyEvents(await tg.sendVoice(core, s, peer(k) || { is_self: true }, bytes, { mime, duration: (Date.now() - started) / 1000, replyTo: replyTarget(), waveform: await recordWave(blob) })); st.reply = null; showBar(); } catch (err) { toast(err.message); }
  };
  recorder.start();
  $('mic').classList.add('rec'); $('text').placeholder = t('recording');
}

// ---------- new chats ----------
async function pickContacts(multi, title) {
  const cs = await tg.contacts(core, s); addPeers(cs.peers);
  return new Promise((ok) => {
    const sheet = modal(`<h3>${title || t(multi ? 'newGroup' : 'newMessage')}</h3><input id="pk-q" type="search" placeholder="${t('search')}"><ul class="pick-list">${cs.keys.map((k) =>
      `<li class="row" data-k="${esc(k)}">${avatar(k)}<span class="name">${esc(nameOf(k))}</span>${multi ? `<input type="checkbox" class="switch" data-c="${esc(k)}">` : '<span></span>'}<span class="sub">${esc(ui.statusText(peer(k)))}</span></li>`).join('')}</ul>
      ${multi ? `<div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('next')}</button></div>` : ''}`);
    fillAvatars(sheet);
    sheet.querySelector('#pk-q').oninput = (e) => { const q = e.target.value.toLowerCase(); for (const li of sheet.querySelectorAll('.row')) li.hidden = !nameOf(li.dataset.k).toLowerCase().includes(q); };
    if (!multi) for (const li of sheet.querySelectorAll('.row')) li.onclick = () => { $('modal').hidden = true; ok([li.dataset.k]); };
    else {
      for (const li of sheet.querySelectorAll('.row')) li.onclick = (e) => { if (e.target.tagName !== 'INPUT') { const c = li.querySelector('input'); c.checked = !c.checked; } };
      sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ok([]); };
      sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; ok([...sheet.querySelectorAll('input[data-c]:checked')].map((c) => c.dataset.c)); };
    }
  });
}
function askTitle(kind) {
  return new Promise((ok) => {
    const sheet = modal(`<h3>${t(kind === 'group' ? 'newGroup' : 'newChannel')}</h3><input id="nt-title" placeholder="${t(kind === 'group' ? 'groupName' : 'channelName')}">
      ${kind === 'channel' ? `<textarea id="nt-about" rows="2" placeholder="${t('description')}"></textarea>` : ''}<div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('create')}</button></div>`);
    sheet.querySelector('#nt-title').focus();
    sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ok(null); };
    sheet.querySelector('[data-x="ok"]').onclick = () => { const v = sheet.querySelector('#nt-title').value.trim(); if (!v) return; $('modal').hidden = true; ok({ title: v, about: sheet.querySelector('#nt-about')?.value.trim() || '' }); };
  });
}
async function newChat(kind) {
  closePopups();
  try {
    if (kind === 'message') { const [k] = await pickContacts(false); if (k) openChat(k); return; }
    let res;
    if (kind === 'group') {
      const ks = await pickContacts(true); if (!ks.length) return;
      const v = await askTitle('group'); if (!v) return;
      res = await tg.createGroup(core, s, v.title, ks.map(peer));
    } else {
      const v = await askTitle('channel'); if (!v) return;
      res = await tg.createChannel(core, s, v.title, v.about, true);
    }
    addPeers(res.peers);
    await loadDialogs(0);
    if (res.keys[0]) openChat(res.keys[0]);
  } catch (err) { toast(err.message); }
}

// ---------- stickers ----------
/// A sticker as a button: the picture (or animation) once it loads, the emoji until then.
function stickerButton(st0, onClick) {
  const b = document.createElement('button'); b.textContent = st0.emoji || '🙂'; b.title = st0.emoji || '';
  b.onclick = onClick;
  const thumb = st0.mime === 'application/x-tgsticker' ? st0.size_type : '';
  if (st0.mime === 'application/x-tgsticker') playTgs(b, st0, 144, 1);
  if (st0.mime !== 'application/x-tgsticker' || thumb) media.document(st0, thumb).then((bytes) => { if (b.querySelector('canvas')) return; b.innerHTML = st0.mime === 'video/webm' ? `<video src="${URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }))}" autoplay loop muted playsinline style="width:100%"></video>` : `<img src="${URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }))}" alt="">`; }).catch(() => {});
  return b;
}
/// Adds a sticker to Favourites or takes it off; from Recent it can also be removed.
async function faveToggle(doc) {
  const on = (st.faved ||= new Set()).has(String(doc.id));
  try { await tg.faveSticker(core, s, doc, on); st.faved[on ? 'delete' : 'add'](String(doc.id)); delete $('sticker-grid').dataset.loaded; toast(t(on ? 'favRemoved' : 'favAdded')); } catch (err) { toast(friendly(err)); }
}
function stickerMenu(doc, kind, e) {
  const on = (st.faved ||= new Set()).has(String(doc.id));
  const items = [['fav', on ? t('favRemove') : t('favAdd')], ...(kind === 'recent' ? [['rmRecent', t('removeRecent')]] : [])];
  const m = $('sticker-menu');
  m.innerHTML = items.map(([a, l]) => `<button data-s="${a}">${a === 'fav' ? '⭐' : '✕'} ${esc(l)}</button>`).join('');
  m.style.left = Math.max(4, (e.clientX || 0) - 100) + 'px'; m.style.top = Math.max(4, (e.clientY || 0) - 10) + 'px'; m.hidden = false;
  for (const b of m.querySelectorAll('[data-s]')) b.onclick = async () => {
    m.hidden = true;
    if (b.dataset.s === 'fav') return faveToggle(doc);
    try { await tg.unsaveRecentSticker(core, s, doc); delete $('sticker-grid').dataset.loaded; showStickers(); } catch (err) { toast(friendly(err)); }
  };
}
/// The list of who reacted, with a tab for all and one for each reaction.
async function showReactors(k, id) {
  const m = cache(k).byId.get(id), kinds = (m?.reactions || []).filter((r) => r.count);
  const sheet = modal(`<h3>${t('reactionsTitle')}</h3><nav class="chips" id="rx-tabs"><button data-rx="" class="on">❤ ${kinds.reduce((n, r) => n + r.count, 0)}</button>${kinds.map((r) => `<button data-rx="${esc(r.emoji)}">${esc(r.emoji)} ${r.count}</button>`).join('')}</nav><ul class="pick-list" id="rx-list"><li class="muted">${t('loading')}</li></ul><div class="actions"><button data-x="close">${t('close')}</button></div>`);
  sheet.querySelector('[data-x="close"]').onclick = () => { $('modal').hidden = true; };
  const load = async (emoji) => {
    const box = sheet.querySelector('#rx-list'); box.innerHTML = `<li class="muted">${t('loading')}</li>`;
    try {
      const r = await tg.reactors(core, s, peer(k) || { is_self: true }, id, { emoji }); addPeers(r.peers);
      box.innerHTML = r.reactors.map((x) => `<li class="row" data-k="${esc(x.peer)}">${avatar(x.peer)}<span class="name">${esc(x.peer === st.me ? t('you') : nameOf(x.peer))}</span><span class="time">${esc(x.emoji === 'custom' ? '✨' : x.emoji === 'star' ? '⭐' : x.emoji)}</span><span class="sub">${esc(ui.dayLabel(x.date))} ${esc(ui.clock(x.date))}</span><span></span></li>`).join('') || `<li class="muted">${t('nothing')}</li>`;
      fillAvatars(box);
      for (const li of box.querySelectorAll('[data-k]')) li.onclick = () => { if (li.dataset.k === st.me) return; $('modal').hidden = true; openChat(li.dataset.k); };
    } catch (err) { box.innerHTML = `<li class="muted">${esc(friendly(err))}</li>`; }
  };
  for (const b of sheet.querySelectorAll('[data-rx]')) b.onclick = () => { for (const x of sheet.querySelectorAll('[data-rx]')) x.classList.toggle('on', x === b); load(b.dataset.rx); };
  load('');
}
const faveFrom = (id) => { const m = cache(st.open).byId.get(id); if (m?.media) faveToggle(m.media); };
const sendSticker = async (st0) => { try { applyEvents(await tg.sendDocument(core, s, peer(st.open) || { is_self: true }, st0, { replyTo: replyTarget() })); st.reply = null; showBar(); } catch (err) { toast(err.message); } };
/// A sticker set's preview: its stickers (a tap sends one) and Add or Remove.
async function showStickerSet(ref) {
  const sheet = modal(`<h3>${t('loading')}</h3>`);
  try {
    const set = ref.name ? await tg.stickerSetByName(core, s, ref.name) : await tg.stickerSet(core, s, ref);
    sheet.innerHTML = `<h3>${esc(set.title)}</h3><div class="grid stickers set-grid"></div>
      <div class="actions"><button data-x="cancel">${t('close')}</button><button data-x="toggle" class="${set.installed ? 'danger' : ''}">${set.installed ? t('removeStickers') : t('addStickers', set.stickers.length)}</button></div>`;
    const grid = sheet.querySelector('.set-grid');
    for (const st0 of set.stickers) grid.append(stickerButton(st0, () => { $('modal').hidden = true; if (st.open && canWrite(st.open)) sendSticker(st0); }));
    sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
    sheet.querySelector('[data-x="toggle"]').onclick = async () => {
      $('modal').hidden = true;
      try { await tg.installStickerSet(core, s, set, set.installed); delete $('sticker-grid').dataset.loaded; toast(set.installed ? t('stickersRemoved') : t('stickersAdded')); if (!$('settings').hidden && $('settings').querySelector('#sets')) showSettings('stickers'); } catch (err) { toast(err.message); }
    };
  } catch (err) { sheet.innerHTML = `<h3>${esc(err.message)}</h3><div class="actions"><button data-x="cancel">${t('close')}</button></div>`; sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; }; }
}

async function showStickers() {
  const grid = $('sticker-grid');
  if (grid.dataset.loaded) return;
  grid.dataset.loaded = '1'; grid.textContent = t('loading');
  try {
    const [sets, faved, recent] = await Promise.all([tg.stickerSets(core, s), tg.favedStickers(core, s).catch(() => []), tg.recentStickers(core, s).catch(() => [])]);
    grid.innerHTML = '';
    st.faved = new Set(faved.map((x) => String(x.id)));
    // Favourites, then Recent (without the favourites), then the sets; right-click a sticker to add or remove it.
    const section = (title, list, kind) => {
      if (!list.length) return;
      grid.insertAdjacentHTML('beforeend', `<div class="set-title" data-sec="${kind}">${esc(title)}</div>`);
      for (const st0 of list) { const b = stickerButton(st0, () => { closePopups(); sendSticker(st0); }); b.dataset.sec = kind; b.oncontextmenu = (e) => { e.preventDefault(); stickerMenu(st0, kind, e); }; grid.append(b); }
    };
    section(t('favStickers'), faved, 'fav');
    section(t('recent'), recent.filter((x) => !st.faved.has(String(x.id))).slice(0, 20), 'recent');
    for (const set0 of sets.slice(0, 10)) {
      const set = await tg.stickerSet(core, s, set0);
      grid.insertAdjacentHTML('beforeend', `<div class="set-title">${esc(set.title)}</div>`);
      for (const st0 of set.stickers) { const b = stickerButton(st0, () => { closePopups(); sendSticker(st0); }); b.oncontextmenu = (e) => { e.preventDefault(); stickerMenu(st0, 'set', e); }; grid.append(b); }
    }
    if (!sets.length) grid.textContent = t('nothing');
  } catch (err) { grid.textContent = err.message; delete grid.dataset.loaded; }
}

// ---------- settings ----------
const folderSummary = (f) => [...['contacts', 'non_contacts', 'groups', 'broadcasts', 'bots'].filter((x) => f[x]).map((x) => t('ft_' + x)), ...(f.include.length || f.pinned.length ? [`${new Set([...f.include, ...f.pinned]).size} ${t('chatsN')}`] : [])].join(', ');
function pickChats(title) {
  const list = [...st.dialogs.values()].sort(byDate);
  return new Promise((ok) => {
    const sheet = modal(`<h3>${esc(title)}</h3><input id="pc-q" type="search" placeholder="${t('search')}"><ul class="pick-list">${list.map((d) => `<li class="row" data-k="${esc(d.peer)}">${avatar(d.peer)}<span class="name">${esc(nameOf(d.peer))}</span><input type="checkbox" class="switch" data-c="${esc(d.peer)}"><span class="sub"></span><span></span></li>`).join('')}</ul>
      <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('add')}</button></div>`);
    fillAvatars(sheet);
    sheet.querySelector('#pc-q').oninput = (e) => { const q = e.target.value.toLowerCase(); for (const li of sheet.querySelectorAll('.row')) li.hidden = !nameOf(li.dataset.k).toLowerCase().includes(q); };
    for (const li of sheet.querySelectorAll('.row')) li.onclick = (e) => { if (e.target.tagName !== 'INPUT') { const c = li.querySelector('input'); c.checked = !c.checked; } };
    sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ok([]); };
    sheet.querySelector('[data-x="ok"]').onclick = () => { $('modal').hidden = true; ok([...sheet.querySelectorAll('input[data-c]:checked')].map((c) => c.dataset.c)); };
  });
}
const pvSummary = (pv) => t(['everybody', 'myContacts', 'nobody'][pv.value]) + (pv.deny.length ? ` (−${pv.deny.length})` : '') + (pv.allow.length ? ` (+${pv.allow.length})` : '');
async function showSettings(page = 'main') {
  const el = $('settings'); el.hidden = false;
  const me = peer(st.me) || {};
  const back = (to) => `<header><button class="icon" data-back="${to}">←</button><b>${t(page === 'main' ? 'settings' : page)}</b></header>`;
  if (page === 'main') {
    const myAv = me.photo ? `<div class="avatar big" data-av="${esc(st.me)}" style="background:${ui.avatarColor(me.id)}">${esc(ui.initials(me.name))}</div>` : `<div class="avatar big" style="background:${ui.avatarColor(me.id || 0)}">${esc(ui.initials(me.name))}</div>`;
    el.innerHTML = `${back('')}<div class="center">${myAv}<h2>${esc(me.name || '')}</h2><div class="muted">${me.phone ? '+' + esc(me.phone) : ''}${me.username ? ' · @' + esc(me.username) : ''}</div></div>
      <div class="sect"><label class="item" style="cursor:pointer"><span>📷</span><span class="k">${t('changePhoto')}</span><input type="file" id="ph-file" accept="image/jpeg,image/png" hidden></label>
      <button class="item" data-go="editProfile"><span>✎</span><span class="k">${t('editProfile')}</span></button>
      <button class="item" data-go="general"><span>⚙</span><span class="k">${t('general')}</span></button>
      <button class="item" data-go="notifications"><span>🔔</span><span class="k">${t('notifications')}</span></button>
      <button class="item" data-go="stickers"><span>🐱</span><span class="k">${t('stickersPage')}</span></button>
      <button class="item" data-go="data"><span>💾</span><span class="k">${t('dataStorage')}</span></button>
      <button class="item" data-go="devices"><span>💻</span><span class="k">${t('devices')}</span></button>
      <button class="item" data-go="privacy"><span>🔒</span><span class="k">${t('privacy')}</span></button>
      <button class="item" data-go="folders"><span>🗂</span><span class="k">${t('folders')}</span></button>
      <button class="item" data-go="power"><span>🔋</span><span class="k">${t('powerSaving')}</span></button></div>
      <div class="sect"><div class="item"><span>ⓘ</span><span class="k">Telegram on Blood<small>${t('core')}</small></span></div></div>`;
  } else if (page === 'general') {
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('theme')}</h4>${['blood', 'dark', 'light', 'system'].map((v) => `<label class="item"><input type="radio" name="theme" value="${v}" ${prefs.theme === v ? 'checked' : ''}> <span class="k">${t('theme' + v[0].toUpperCase() + v.slice(1))}</span></label>`).join('')}
      <h4>${t('accent')}</h4><div class="swatches">${ACCENTS.map((c) => `<button data-c="${c}" class="${prefs.accent === c ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>
      <h4>${t('chatBg')}</h4><div class="swatches bgs">${Object.entries(BACKGROUNDS).map(([k, v]) => `<button data-bg="${k}" class="${(prefs.bg || '') === k && !prefs.bgColor ? 'on' : ''}" style="background:${v || 'var(--chat-bg)'}" title="${k || t('default')}"></button>`).join('')}<label class="bg-color" title="${t('ownColor')}"><input type="color" id="bg-color" value="${prefs.bgColor || '#c8d7a5'}"></label></div>
      <h4>${t('textSize')}: <span id="fs-v">${prefs.fs}</span></h4><div class="item"><input type="range" id="fs" min="12" max="20" value="${prefs.fs}"></div></div>
      <div class="sect"><label class="item"><span class="k">${t('enterSends')}</span><input type="checkbox" class="switch" id="p-enter" ${prefs.enter ? 'checked' : ''}></label>
      <label class="item"><span class="k">${t('language')}</span><select id="p-lang"><option value="ru">Русский</option><option value="uk">Українська</option><option value="en">English</option></select></label></div>`;
    el.querySelector('#p-lang').value = prefs.lang;
    for (const r of el.querySelectorAll('[name="theme"]')) r.onchange = () => { prefs.theme = r.value; savePrefs(); };
    for (const b of el.querySelectorAll('[data-c]')) b.onclick = () => { prefs.accent = b.dataset.c; savePrefs(); showSettings('general'); };
    for (const b of el.querySelectorAll('[data-bg]')) b.onclick = () => { prefs.bg = b.dataset.bg; prefs.bgColor = ''; savePrefs(); showSettings('general'); };
    el.querySelector('#bg-color').oninput = (e) => { prefs.bgColor = e.target.value; prefs.bg = ''; savePrefs(); };
    el.querySelector('#fs').oninput = (e) => { prefs.fs = Number(e.target.value); el.querySelector('#fs-v').textContent = prefs.fs; savePrefs(); };
    el.querySelector('#p-enter').onchange = (e) => { prefs.enter = e.target.checked; savePrefs(); };
    el.querySelector('#p-lang').onchange = (e) => { prefs.lang = e.target.value; savePrefs(); showSettings('general'); renderChats(); if (st.open) { renderHead(); renderMessages(); } };
  } else if (page === 'stickers') {
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('mySets')}</h4><div id="sets">${t('loading')}</div></div>
      <div class="sect"><h4>${t('findSets')}</h4><input id="set-q" type="search" placeholder="${t('search')}"><div id="set-found"></div></div>
      <div class="sect"><label class="item"><span class="k">${t('suggestByEmoji')}<small>${t('suggestByEmojiNote')}</small></span><input type="checkbox" class="switch" id="p-suggest" ${prefs.suggestStickers ? 'checked' : ''}></label>
      <label class="item"><span class="k">${t('loopStickers')}</span><input type="checkbox" class="switch" id="p-loop" ${prefs.loopStickers ? 'checked' : ''}></label></div>`;
    el.querySelector('#p-suggest').onchange = (ev) => { prefs.suggestStickers = ev.target.checked; savePrefs(); };
    el.querySelector('#p-loop').onchange = (ev) => { prefs.loopStickers = ev.target.checked; savePrefs(); };
    const row = (x, add) => `<div class="item"><span>🐱</span><span class="k">${esc(x.title)}<small>${x.count} ${ui.plural(x.count, 'stickersP')}</small></span><button data-open-set="${esc(x.id)}">${t('view')}</button>${add ? (x.installed ? '' : `<button data-add-set="${esc(x.id)}">${t('add')}</button>`) : `<button class="icon danger" data-rm-set="${esc(x.id)}" aria-label="${t('removeStickers')}">✕</button>`}</div>`;
    const wireRows = (box, list) => {
      for (const b of box.querySelectorAll('[data-open-set]')) b.onclick = () => showStickerSet(list.find((x) => x.id === b.dataset.openSet));
      for (const b of box.querySelectorAll('[data-add-set], [data-rm-set]')) b.onclick = async () => {
        const x = list.find((y) => y.id === (b.dataset.addSet || b.dataset.rmSet));
        try { await tg.installStickerSet(core, s, x, !!b.dataset.rmSet); delete $('sticker-grid').dataset.loaded; toast(b.dataset.rmSet ? t('stickersRemoved') : t('stickersAdded')); showSettings('stickers'); } catch (err) { toast(err.message); }
      };
    };
    const mine = await tg.stickerSets(core, s);
    const box = el.querySelector('#sets'); if (!box) return;
    box.innerHTML = mine.length ? mine.map((x) => row(x, false)).join('') : `<div class="item muted">${t('nothing')}</div>`;
    wireRows(box, mine);
    let seqSets = 0;
    el.querySelector('#set-q').oninput = async (e) => {
      const q = e.target.value.trim(), my = ++seqSets, out = el.querySelector('#set-found');
      if (q.length < 2) { out.innerHTML = ''; return; }
      try { const found = await tg.searchStickerSets(core, s, q); if (my !== seqSets) return; out.innerHTML = found.length ? found.map((x) => row(x, true)).join('') : `<div class="item muted">${t('nothing')}</div>`; wireRows(out, found); } catch (err) { out.textContent = err.message; }
    };
  } else if (page === 'data') {
    const kinds = [['u', 'scopeUsers'], ['g', 'scopeGroups'], ['c', 'scopeChannels']];
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('autoDownload')}</h4>${kinds.map(([kk, label]) => `<div class="item sub-h"><span class="k">${t(label)}</span></div>
      <label class="item"><span class="k">${t('photos')}</span><input type="checkbox" class="switch" data-auto="${kk}:photo" ${autoKind(kk).photo ? 'checked' : ''}></label>
      <label class="item"><span class="k">${t('videosGifs')}</span><input type="checkbox" class="switch" data-auto="${kk}:video" ${autoKind(kk).video ? 'checked' : ''}></label>`).join('')}</div>
      <div class="sect"><h4>${t('autoplay')}</h4><label class="item"><span class="k">GIF</span><input type="checkbox" class="switch" id="p-gif" ${prefs.autoplayGif ? 'checked' : ''}></label></div>
      <div class="sect"><button class="item" data-go="cache"><span>🧹</span><span class="k">${t('clearCache')}</span></button></div>`;
    for (const b of el.querySelectorAll('[data-auto]')) b.onchange = () => {
      const [kk, what] = b.dataset.auto.split(':');
      prefs.auto = { ...prefs.auto, [kk]: { ...autoKind(kk), [what]: b.checked } }; savePrefs();
    };
    el.querySelector('#p-gif').onchange = (e) => { prefs.autoplayGif = e.target.checked; savePrefs(); };
  } else if (page === 'power') {
    const row = (id, key, on) => `<label class="item"><span class="k">${t(key)}</span><input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></label>`;
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('powerSaving')}</h4>
      ${row('pw-low', 'powerLowBattery', prefs.powerLow !== false)}<p class="muted" style="padding:0 16px">${t('powerLowBatteryNote')}</p></div>
      <div class="sect"><h4>${t('animations')}</h4>
      ${row('pw-anim', 'animInterface', prefs.anim !== false)}${row('pw-stk', 'animStickers', prefs.animStickers !== false)}${row('pw-gif', 'animGifs', prefs.autoplayGif)}${row('pw-fx', 'animEffects', prefs.bgEffects !== false)}</div>`;
    const set = (id, f) => { el.querySelector('#' + id).onchange = (e) => { f(e.target.checked); savePrefs(); }; };
    set('pw-low', (v) => { prefs.powerLow = v; }); set('pw-anim', (v) => { prefs.anim = v; }); set('pw-stk', (v) => { prefs.animStickers = v; });
    set('pw-gif', (v) => { prefs.autoplayGif = v; }); set('pw-fx', (v) => { prefs.bgEffects = v; });
  } else if (page === 'devices') {
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('sessions')}</h4><div id="sess">${t('loading')}</div></div>`;
    await fillSessions(el, 'devices');
  } else if (page === 'notifications') {
    el.innerHTML = `${back('main')}<div class="sect"><label class="item"><span class="k">${t('desktopNotes')}</span><input type="checkbox" class="switch" id="p-notify" ${prefs.notify ? 'checked' : ''}></label>
      <label class="item"><span class="k">${t('previews')}</span><input type="checkbox" class="switch" id="p-prev" ${prefs.previews ? 'checked' : ''}></label>
      <label class="item"><span class="k">${t('sound')}</span><input type="checkbox" class="switch" id="p-sound" ${prefs.sound ? 'checked' : ''}></label></div>
      ${['scopeUsers', 'scopeGroups', 'scopeChannels'].map((name, i) => `<div class="sect"><h4>${t(name)}</h4>
        <label class="item"><span class="k">${t('notifications')}<small>${scopeNote(i)}</small></span><input type="checkbox" class="switch" data-scope="${i}" ${st.scopes[i].mute_until > Date.now() / 1000 ? '' : 'checked'}></label>
        <label class="item"><span class="k">${t('previews')}</span><input type="checkbox" class="switch" data-scope-prev="${i}" ${st.scopes[i].previews ? 'checked' : ''}></label></div>`).join('')}`;
    for (const b of el.querySelectorAll('[data-scope]')) b.onchange = async (e) => {
      const i = Number(b.dataset.scope);
      try { await setScope(i, { mute_until: e.target.checked ? 0 : 2147483647 }); b.parentElement.querySelector('small').textContent = scopeNote(i); } catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
    };
    for (const b of el.querySelectorAll('[data-scope-prev]')) b.onchange = async (e) => {
      try { await setScope(Number(b.dataset.scopePrev), { previews: e.target.checked }); } catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
    };
    el.querySelector('#p-notify').onchange = async (e) => {
      if (e.target.checked && globalThis.Notification && Notification.permission !== 'granted') { const r = await Notification.requestPermission(); if (r !== 'granted') e.target.checked = false; }
      prefs.notify = e.target.checked; savePrefs();
    };
    el.querySelector('#p-prev').onchange = (e) => { prefs.previews = e.target.checked; savePrefs(); };
    el.querySelector('#p-sound').onchange = (e) => { prefs.sound = e.target.checked; savePrefs(); };
  } else if (page === 'twostep') {
    el.innerHTML = `<header><button class="icon" data-back="privacy">←</button><b>${t('twoStep')}</b></header><div class="sect" id="tw-body"><p class="muted" style="padding:0 16px">…</p></div>`;
    const body = el.querySelector('#tw-body');
    const info = await tg.passwordInfo(core, s).catch(() => null);
    if (!info) { body.innerHTML = `<p class="muted" style="padding:0 16px">${t('loadFailed')}</p>`; return; }
    body.innerHTML = `<p class="muted" style="padding:0 16px">${info.has_password ? t('twoStepOnNote') : t('twoStepNote')}</p>
      ${info.has_password ? `${info.hint ? `<div class="item"><span>💡</span><span class="k">${t('pwHint')}<small>${esc(info.hint)}</small></span></div>` : ''}
        <button class="item" id="tw-change"><span>✎</span><span class="k">${t('pwChange')}</span></button>
        <button class="item danger" id="tw-off"><span>✕</span><span class="k">${t('pwOff')}</span></button>`
      : `<button class="item" id="tw-on"><span>🔑</span><span class="k">${t('pwOn')}</span></button>`}`;
    const sheet = (title, needOld, needNew) => new Promise((ok) => {
      const m = modal(`<h3>${title}</h3>
        ${needOld ? `<input id="tw-cur" type="password" placeholder="${t('pwCurrent')}" autocomplete="current-password">` : ''}
        ${needNew ? `<input id="tw-a" type="password" placeholder="${t('pwNew')}" autocomplete="new-password"><input id="tw-b" type="password" placeholder="${t('passcodeRepeat')}" autocomplete="new-password"><input id="tw-hint" placeholder="${t('pwHintPh')}">` : ''}
        <p class="muted" id="tw-err"></p><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${needNew ? t('save') : t('pwOffBtn')}</button></div>`);
      const v = (id) => m.querySelector(id)?.value ?? '';
      m.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ok(null); };
      m.querySelector('[data-x="ok"]').onclick = async () => {
        const err = m.querySelector('#tw-err');
        if (needNew && !v('#tw-a')) { err.textContent = t('pwEmpty'); return; }
        if (needNew && v('#tw-a') !== v('#tw-b')) { err.textContent = t('passcodeMismatch'); return; }
        if (needNew && v('#tw-hint') && v('#tw-hint') === v('#tw-a')) { err.textContent = t('pwHintSame'); return; }
        const btn = m.querySelector('[data-x="ok"]'); btn.disabled = true; err.textContent = t('pwWorking');
        try { await tg.setPassword(core, s, v('#tw-cur'), needNew ? v('#tw-a') : '', v('#tw-hint')); $('modal').hidden = true; ok(true); }
        catch (e2) { btn.disabled = false; err.textContent = /PASSWORD_HASH_INVALID/.test(e2.message) ? t('pwWrong') : friendly(e2); }
      };
      m.querySelector('input')?.focus();
    });
    const go = async (title, old, nw, done) => { if (await sheet(title, old, nw)) { toast(done); showSettings('twostep'); } };
    const on = body.querySelector('#tw-on'); if (on) on.onclick = () => go(t('pwOn'), false, true, t('pwSet'));
    const ch = body.querySelector('#tw-change'); if (ch) ch.onclick = () => go(t('pwChange'), true, true, t('pwChanged'));
    const off = body.querySelector('#tw-off'); if (off) off.onclick = () => go(t('pwOff'), true, false, t('pwRemoved'));
  } else if (page === 'passcode') {
    const pc = passcode(), AUTO = [[t('autoLockOff'), 0], [t('min1'), 1], [t('min5'), 5], [t('hour1'), 60], [t('hours5'), 300]];
    el.innerHTML = `<header><button class="icon" data-back="privacy">←</button><b>${t('passcodeLock')}</b></header>
      <div class="sect"><p class="muted" style="padding:0 16px">${t('passcodeNote')}</p>
      ${pc ? `<button class="item" id="pc-change"><span>✎</span><span class="k">${t('passcodeChange')}</span></button>
        <label class="item"><span class="k">${t('autoLock')}</span><select id="pc-auto">${AUTO.map(([l, v]) => `<option value="${v}" ${pc.auto === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <button class="item danger" id="pc-off"><span>✕</span><span class="k">${t('passcodeOff')}</span></button>`
      : `<button class="item" id="pc-on"><span>🔒</span><span class="k">${t('passcodeOn')}</span></button>`}</div>`;
    const ask = () => new Promise((ok) => {
      const sheet = modal(`<h3>${t('passcodeNew')}</h3><input id="pc-a" type="password" inputmode="numeric" placeholder="${t('passcodeEnter')}" autocomplete="new-password"><input id="pc-b" type="password" inputmode="numeric" placeholder="${t('passcodeRepeat')}" autocomplete="new-password"><p class="muted" id="pc-err"></p>
        <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('save')}</button></div>`);
      sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; ok(null); };
      sheet.querySelector('[data-x="ok"]').onclick = () => {
        const a = sheet.querySelector('#pc-a').value, b = sheet.querySelector('#pc-b').value;
        if (a.length < 4) { sheet.querySelector('#pc-err').textContent = t('passcodeShort'); return; }
        if (a !== b) { sheet.querySelector('#pc-err').textContent = t('passcodeMismatch'); return; }
        $('modal').hidden = true; ok(a);
      };
      sheet.querySelector('#pc-a').focus();
    });
    const on = el.querySelector('#pc-on'); if (on) on.onclick = async () => { const c = await ask(); if (!c) return; await setPasscode(c, 0); renderLockButton(); showSettings('passcode'); };
    const ch = el.querySelector('#pc-change'); if (ch) ch.onclick = async () => { const c = await ask(); if (!c) return; await setPasscode(c, passcode()?.auto || 0); toast(t('passcodeChange') + ' ✓'); };
    const au = el.querySelector('#pc-auto'); if (au) au.onchange = () => { const p0 = passcode(); p0.auto = Number(au.value); localStorage.setItem(PASSCODE, JSON.stringify(p0)); };
    const off = el.querySelector('#pc-off'); if (off) off.onclick = () => { localStorage.removeItem(PASSCODE); renderLockButton(); showSettings('passcode'); };
  } else if (page === 'privacy') {
    el.innerHTML = `${back('main')}<div class="sect"><h4>${t('privacy')}</h4>${PV_KEYS.map((k) => `<button class="item" data-go="pv${k}"><span class="k">${t('pvKey' + k)}<small data-pv="${k}">…</small></span></button>`).join('')}</div>
      <div class="sect"><button class="item" data-go="blocked"><span>⛔</span><span class="k">${t('blockedUsers')}<small id="bl-n">…</small></span></button>
      <button class="item" data-go="twostep"><span>🔑</span><span class="k">${t('twoStep')}<small id="pw-s">…</small></span></button>
      <button class="item" data-go="passcode"><span>🔒</span><span class="k">${t('passcodeLock')}<small>${passcode() ? t('on') : t('off')}</small></span></button>
      <button class="item" data-go="username"><span>@</span><span class="k">${t('username')}<small>${me.username ? '@' + esc(me.username) : t('none')}</small></span></button></div>
      <div class="sect"><h4>${t('newChatsUnknown')}</h4><label class="item"><span class="k">${t('archiveMuteNew')}<small>${t('archiveMuteNewNote')}</small></span><input type="checkbox" class="switch" id="gp-archive" disabled></label></div>
      <div class="sect"><h4>${t('sessions')}</h4><div id="sess">${t('loading')}</div></div>`;
    const alive = () => !!el.querySelector('#sess');
    gpSwitch(el.querySelector('#gp-archive'), 'archive_mute');
    for (const k of PV_KEYS) tg.privacy(core, s, k).then((pv) => { st.privacy[k] = pv; addPeers(pv.peers); const sm = el.querySelector(`[data-pv="${k}"]`); if (sm) sm.textContent = pvSummary(pv); }).catch(() => {});
    tg.blocked(core, s).then((b) => { addPeers(b.peers); const n = el.querySelector('#bl-n'); if (n) n.textContent = b.count ? String(b.count) : t('none'); }).catch(() => {});
    tg.passwordInfo(core, s).then((p) => { const n = el.querySelector('#pw-s'); if (n) n.textContent = p.has_password ? t('on') : t('off'); }).catch(() => {});
    await fillSessions(el, 'privacy');
  } else if (/^pv\d$/.test(page)) {
    const key = Number(page[2]);
    const pv = st.privacy[key] || await tg.privacy(core, s, key);
    st.privacy[key] = pv; addPeers(pv.peers);
    const excRows = (list, which) => list.map((k) => `<div class="item"><span class="avatar sm" data-av="${esc(k)}" style="background:${ui.avatarColor(peer(k)?.id || 0)}">${esc(ui.initials(nameOf(k)))}</span><span class="k">${esc(nameOf(k))}</span><button class="icon" data-rm="${which}:${esc(k)}">✕</button></div>`).join('');
    el.innerHTML = `<header><button class="icon" data-back="privacy">←</button><b>${t('pvKey' + key)}</b></header>
      <div class="sect"><h4>${t('whoCan')}</h4>${[0, 1, 2].map((v) => `<label class="item"><input type="radio" name="pv" value="${v}" ${pv.value === v ? 'checked' : ''}> <span class="k">${t(['everybody', 'myContacts', 'nobody'][v])}</span></label>`).join('')}</div>
      ${pv.value !== 0 ? `<div class="sect"><h4>${t('alwaysShare')}</h4>${excRows(pv.allow, 'allow')}<button class="item" data-add="allow"><span>＋</span><span class="k">${t('addUsers')}</span></button></div>` : ''}
      ${pv.value !== 2 ? `<div class="sect"><h4>${t('neverShare')}</h4>${excRows(pv.deny, 'deny')}<button class="item" data-add="deny"><span>＋</span><span class="k">${t('addUsers')}</span></button></div>` : ''}
      ${key === 0 ? `<div class="sect"><h4>${t('findByPhone')}</h4>${[0, 1].map((v) => `<label class="item"><input type="radio" name="pv9" value="${v}"> <span class="k">${t(['everybody', 'myContacts'][v])}</span></label>`).join('')}<p class="muted" style="padding:0 16px">${t('findByPhoneNote')}</p></div>` : ''}
      ${key === 1 ? `<div class="sect"><label class="item"><span class="k">${t('hideReadTime')}<small>${t('hideReadTimeNote')}</small></span><input type="checkbox" class="switch" id="gp-read" disabled></label></div>` : ''}`;
    gpSwitch(el.querySelector('#gp-read'), 'hide_read_marks');
    const save = async (value, allow, deny) => {
      try { const res = await tg.setPrivacy(core, s, key, value, { allow: allow.map(peer).filter(Boolean), deny: deny.map(peer).filter(Boolean) }); addPeers(res.peers); st.privacy[key] = res; showSettings(page); }
      catch (err) { toast(err.message); }
    };
    for (const r of el.querySelectorAll('[name="pv"]')) r.onchange = () => save(Number(r.value), pv.allow, pv.deny);
    if (key === 0) {
      const radios = [...el.querySelectorAll('[name="pv9"]')];
      tg.privacy(core, s, 9).then((p9) => { st.privacy[9] = p9; const r = radios[p9.value === 0 ? 0 : 1]; if (r) r.checked = true; }).catch(() => {});
      for (const r of radios) r.onchange = async () => { try { st.privacy[9] = await tg.setPrivacy(core, s, 9, Number(r.value), { allow: [], deny: [] }); } catch (err) { toast(friendly(err)); } };
    }
    for (const b of el.querySelectorAll('[data-rm]')) b.onclick = () => { const [which, k] = b.dataset.rm.split(':'); save(pv.value, which === 'allow' ? pv.allow.filter((x) => x !== k) : pv.allow, which === 'deny' ? pv.deny.filter((x) => x !== k) : pv.deny); };
    for (const b of el.querySelectorAll('[data-add]')) b.onclick = async () => {
      const ks = await pickContacts(true, t(b.dataset.add === 'allow' ? 'alwaysShare' : 'neverShare')); if (!ks.length) return;
      const which = b.dataset.add, other = which === 'allow' ? 'deny' : 'allow';
      const next = { allow: pv.allow, deny: pv.deny };
      next[which] = [...new Set([...pv[which], ...ks])]; next[other] = pv[other].filter((x) => !ks.includes(x));
      save(pv.value, next.allow, next.deny);
    };
  } else if (page === 'blocked') {
    el.innerHTML = `<header><button class="icon" data-back="privacy">←</button><b>${t('blockedUsers')}</b></header><div class="sect" id="bl-list">${t('loading')}</div>
      <div class="sect"><button class="item" id="bl-add"><span>＋</span><span class="k">${t('blockUser')}</span></button></div>`;
    const b = await tg.blocked(core, s); addPeers(b.peers);
    const box = el.querySelector('#bl-list'); if (!box) return;
    box.innerHTML = b.keys.length ? b.keys.map((k) => `<div class="item"><span class="avatar sm" data-av="${esc(k)}" style="background:${ui.avatarColor(peer(k)?.id || 0)}">${esc(ui.initials(nameOf(k)))}</span><span class="k">${esc(nameOf(k))}</span><button data-unblock="${esc(k)}">${t('unblock')}</button></div>`).join('') : `<div class="item muted">${t('nothing')}</div>`;
    for (const u of el.querySelectorAll('[data-unblock]')) u.onclick = async () => { try { await tg.block(core, s, peer(u.dataset.unblock), false); showSettings('blocked'); } catch (err) { toast(err.message); } };
    el.querySelector('#bl-add').onclick = async () => { const [k] = await pickContacts(false, t('blockUser')); if (!k) return; try { await tg.block(core, s, peer(k), true); showSettings('blocked'); } catch (err) { toast(err.message); } };
  } else if (page === 'username') {
    el.innerHTML = `<header><button class="icon" data-back="privacy">←</button><b>${t('username')}</b></header><div class="sect" style="padding:12px 16px;display:grid;gap:10px">
      <label>${t('username')}<input id="un" value="${esc(me.username || '')}" autocomplete="off" spellcheck="false"></label><small id="un-s" class="muted">${t('usernameHint')}</small>
      <button class="primary" id="un-save">${t('save')}</button></div>`;
    const inp = el.querySelector('#un'), note = el.querySelector('#un-s');
    let timer;
    inp.oninput = () => {
      clearTimeout(timer); const v = inp.value.trim().replace(/^@/, '');
      if (!v || v === me.username) { note.textContent = t('usernameHint'); note.className = 'muted'; return; }
      timer = setTimeout(async () => {
        try { const free = await tg.checkUsername(core, s, v); if (inp.value.trim().replace(/^@/, '') !== v) return; note.textContent = free ? t('usernameFree', v) : t('usernameTaken'); note.className = free ? 'ok' : 'danger'; }
        catch { note.textContent = t('usernameBad'); note.className = 'danger'; }
      }, T.usernameDelay ?? 400);
    };
    el.querySelector('#un-save').onclick = async () => {
      const v = inp.value.trim().replace(/^@/, '');
      try { await tg.setUsername(core, s, v); if (peer(st.me)) peer(st.me).username = v; toast(t('save') + ' ✓'); showSettings('privacy'); } catch (err) { toast(err.message); }
    };
  } else if (page === 'contacts') {
    el.innerHTML = `${back('')}<div class="sect" style="padding:8px 16px"><input id="ct-q" type="search" placeholder="${t('search')}"></div>
      <div class="sect"><button class="item" id="ct-add"><span>＋</span><span class="k">${t('addContact')}</span></button></div>
      <div class="sect" style="padding:0 12px"><nav class="chips">${['seen', 'name'].map((x) => `<button data-sort="${x}" class="${(prefs.contactSort || 'seen') === x ? 'on' : ''}">${t('sort_' + x)}</button>`).join('')}</nav></div><div class="sect" id="ct-list">${t('loading')}</div>`;
    for (const b of el.querySelectorAll('[data-sort]')) b.onclick = () => { prefs.contactSort = b.dataset.sort; savePrefs(); showSettings('contacts'); };
    const cs = await tg.contacts(core, s); addPeers(cs.peers);
    const box = el.querySelector('#ct-list'); if (!box) return;
    // By last seen: online first, then the most recent; by name: alphabetical.
    const seenAt = (k) => { const v = peer(k)?.status || ''; return v === 'online' ? Infinity : Number(v.split(':')[1]) || 0; };
    const order = [...cs.keys].sort((a, b) => (prefs.contactSort === 'name' ? 0 : seenAt(b) - seenAt(a)) || nameOf(a).localeCompare(nameOf(b)));
    box.innerHTML = order.length ? order.map((k) => `<div class="row" data-k="${esc(k)}">${avatar(k)}<span class="name">${esc(nameOf(k))}</span><span></span><span class="sub">${esc(ui.statusText(peer(k)))}</span><button class="icon danger" data-delc="${esc(k)}" aria-label="${t('deleteContact')}">✕</button></div>`).join('') : `<div class="item muted">${t('nothing')}</div>`;
    for (const r of box.querySelectorAll('.row')) r.onclick = (e) => { if (e.target.closest('[data-delc]')) return; el.hidden = true; openChat(r.dataset.k); };
    for (const b of box.querySelectorAll('[data-delc]')) b.onclick = () => {
      const k = b.dataset.delc;
      const sheet = modal(`<h3>${t('deleteContact')}: ${esc(nameOf(k))}</h3><div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok" class="danger">${t('deleteContact')}</button></div>`);
      sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
      sheet.querySelector('[data-x="ok"]').onclick = async () => { $('modal').hidden = true; try { await tg.deleteContact(core, s, peer(k)); showSettings('contacts'); } catch (err) { toast(err.message); } };
    };
    el.querySelector('#ct-q').oninput = (e) => { const q = e.target.value.toLowerCase(); for (const r of box.querySelectorAll('.row')) r.hidden = !nameOf(r.dataset.k).toLowerCase().includes(q); };
    el.querySelector('#ct-add').onclick = () => {
      const sheet = modal(`<h3>${t('addContact')}</h3><input id="ac-first" placeholder="${t('first')}"><input id="ac-last" placeholder="${t('last')}"><input id="ac-phone" type="tel" placeholder="${t('phone')}">
        <div class="actions"><button data-x="cancel">${t('cancel')}</button><button data-x="ok">${t('add')}</button></div>`);
      sheet.querySelector('[data-x="cancel"]').onclick = () => { $('modal').hidden = true; };
      sheet.querySelector('[data-x="ok"]').onclick = async () => {
        const first = sheet.querySelector('#ac-first').value.trim(), last = sheet.querySelector('#ac-last').value.trim(), phone = sheet.querySelector('#ac-phone').value.trim();
        if (!first || phone.replace(/\D/g, '').length < 5) return;
        $('modal').hidden = true;
        try { const r = await tg.addContact(core, s, phone, first, last); addPeers(r.peers); toast(r.keys.length ? t('contactAdded') : t('notOnTelegram')); showSettings('contacts'); } catch (err) { toast(err.message); }
      };
    };
  } else if (page === 'folders') {
    el.innerHTML = `${back('main')}<div class="sect">${st.filters.length ? st.filters.map((f) => `<button class="item" data-fid="${f.id}"><span>${esc(f.emoticon || '🗂')}</span><span class="k">${esc(f.title)}<small>${folderSummary(f)}</small></span><span>›</span></button>`).join('') : `<div class="item muted">${t('nothing')}</div>`}</div>
      <div class="sect"><button class="item" id="fl-new"><span>＋</span><span class="k">${t('newFolder')}</span></button></div>
      <div class="sect" id="fl-sugg" hidden><h4>${t('recommendedFolders')}</h4></div>`;
    // Recommended folders (messages.getSuggestedDialogFilters), minus those already made; Add saves one as it is.
    tg.suggestedFilters(core, s).then((list) => {
      const box = el.querySelector('#fl-sugg'); if (!box) return;
      const have = new Set(st.filters.map((f) => f.title.toLowerCase()));
      list = list.filter((x) => !have.has(x.filter.title.toLowerCase()));
      if (!list.length) return;
      box.hidden = false;
      box.insertAdjacentHTML('beforeend', list.map((x, i) => `<div class="item"><span>${esc(x.filter.emoticon || '🗂')}</span><span class="k">${esc(x.filter.title)}<small>${esc(x.description)}</small></span><button class="pill" data-sugg="${i}">${t('add')}</button></div>`).join(''));
      for (const b of box.querySelectorAll('[data-sugg]')) b.onclick = async () => {
        const f = list[Number(b.dataset.sugg)].filter, id = Math.max(1, ...st.filters.map((x) => x.id)) + 1;
        b.disabled = true;
        try { await tg.saveFilter(core, s, id, { ...f, include: [], exclude: [], pinned: [] }); st.filters = await tg.dialogFilters(core, s); renderFolders(); renderChats(); showSettings('folders'); }
        catch (err) { b.disabled = false; toast(friendly(err)); }
      };
    }).catch(() => {});
    for (const b of el.querySelectorAll('[data-fid]')) b.onclick = () => { st.editFilter = structuredClone(st.filters.find((f) => f.id === Number(b.dataset.fid))); for (const w of ['include', 'exclude', 'pinned']) st.editFilter[w] = st.editFilter[w].map((k) => k === 'self' ? st.me : k); showSettings('folder'); };
    el.querySelector('#fl-new').onclick = () => {
      const id = Math.max(1, ...st.filters.map((f) => f.id)) + 1;
      st.editFilter = { id, isNew: true, title: '', emoticon: '', contacts: false, non_contacts: false, groups: false, broadcasts: false, bots: false, exclude_muted: false, exclude_read: false, exclude_archived: false, include: [], exclude: [], pinned: [] };
      showSettings('folder');
    };
  } else if (page === 'folder') {
    const f = st.editFilter;
    const types = ['contacts', 'non_contacts', 'groups', 'broadcasts', 'bots'], excl = ['exclude_muted', 'exclude_read', 'exclude_archived'];
    const chips = (list, which) => list.map((k) => `<div class="item"><span class="k">${esc(nameOf(k))}</span><button class="icon" data-rmc="${which}:${esc(k)}">✕</button></div>`).join('');
    el.innerHTML = `<header><button class="icon" data-back="folders">←</button><b>${esc(f.isNew ? t('newFolder') : f.title)}</b></header>
      <div class="sect" style="padding:12px 16px"><input id="fl-title" value="${esc(f.title)}" placeholder="${t('folderName')}" maxlength="12"></div>
      <div class="sect"><h4>${t('included')}</h4>${types.map((x) => `<label class="item"><span class="k">${t('ft_' + x)}</span><input type="checkbox" class="switch" data-flag="${x}" ${f[x] ? 'checked' : ''}></label>`).join('')}
      ${chips([...f.pinned, ...f.include.filter((k) => !f.pinned.includes(k))], 'include')}<button class="item" data-addc="include"><span>＋</span><span class="k">${t('addChats')}</span></button></div>
      <div class="sect"><h4>${t('excluded')}</h4>${excl.map((x) => `<label class="item"><span class="k">${t('ft_' + x)}</span><input type="checkbox" class="switch" data-flag="${x}" ${f[x] ? 'checked' : ''}></label>`).join('')}
      ${chips(f.exclude, 'exclude')}<button class="item" data-addc="exclude"><span>＋</span><span class="k">${t('addChats')}</span></button></div>
      <div class="sect" style="padding:12px 16px;display:grid;gap:8px"><button class="primary" id="fl-save">${t('save')}</button>${f.isNew ? '' : `<button class="danger" id="fl-del">${t('deleteFolder')}</button>`}</div>`;
    el.querySelector('#fl-title').oninput = (e) => { f.title = e.target.value; };
    for (const c of el.querySelectorAll('[data-flag]')) c.onchange = () => { f[c.dataset.flag] = c.checked; };
    for (const b of el.querySelectorAll('[data-rmc]')) b.onclick = () => { const [w, k] = b.dataset.rmc.split(':'); f[w] = f[w].filter((x) => x !== k); if (w === 'include') f.pinned = f.pinned.filter((x) => x !== k); showSettings('folder'); };
    for (const b of el.querySelectorAll('[data-addc]')) b.onclick = async () => {
      const ks = await pickChats(t('addChats')); if (!ks.length) return;
      const w = b.dataset.addc, o = w === 'include' ? 'exclude' : 'include';
      f[w] = [...new Set([...f[w], ...ks])]; f[o] = f[o].filter((x) => !ks.includes(x)); if (o === 'include') f.pinned = f.pinned.filter((x) => !ks.includes(x));
      showSettings('folder');
    };
    el.querySelector('#fl-save').onclick = async () => {
      if (!f.title.trim()) { toast(t('folderName')); return; }
      if (!types.some((x) => f[x]) && !f.include.length && !f.pinned.length) { toast(t('folderEmpty')); return; }
      const ref = (k) => k === st.me ? { is_self: true } : peer(k);
      try {
        await tg.saveFilter(core, s, f.id, { ...f, title: f.title.trim(), include: f.include.map(ref).filter(Boolean), exclude: f.exclude.map(ref).filter(Boolean), pinned: f.pinned.map(ref).filter(Boolean) });
        st.filters = await tg.dialogFilters(core, s); renderFolders(); renderChats(); showSettings('folders');
      } catch (err) { toast(err.message); }
    };
    const del = el.querySelector('#fl-del');
    if (del) del.onclick = async () => {
      try { await tg.saveFilter(core, s, f.id, null); if (st.filter === f.id) st.filter = 0; st.filters = await tg.dialogFilters(core, s); renderFolders(); renderChats(); showSettings('folders'); } catch (err) { toast(err.message); }
    };
  } else if (page === 'cache') {
    el.innerHTML = `${back('data')}<div class="sect"><button class="item" id="clear"><span>🧹</span><span class="k">${t('clearCache')}</span></button></div>`;
    el.querySelector('#clear').onclick = () => { for (const [k, v] of st.avatars) if (typeof v === 'string' && v.startsWith('blob:')) URL.revokeObjectURL(v); st.avatars.clear(); for (const c of st.msgs.values()) for (const m of c.byId.values()) if (m.media?._url) { URL.revokeObjectURL(m.media._url); delete m.media._url; } toast(t('clearCache') + ' ✓'); };
  } else if (page === 'editProfile') {
    const full = await tg.fullUser(core, s).catch(() => ({ about: '' }));
    const [first, ...rest] = (me.name || '').split(' ');
    el.innerHTML = `${back('main')}<div class="sect" style="padding:12px 16px;display:grid;gap:10px"><label>${t('first')}<input id="pf-first" value="${esc(first || '')}"></label>
      <label>${t('last')}<input id="pf-last" value="${esc(rest.join(' '))}"></label><label>${t('bio')}<textarea id="pf-about" rows="3" maxlength="70">${esc(full.about || '')}</textarea></label>
      <div><b style="font-weight:500">🎂 ${t('birthday')}</b><div style="display:flex;gap:8px;margin-top:6px"><select id="pf-bd" aria-label="${t('bdayDay')}"><option value="0">${t('bdayDay')}</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${full.bday_day === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>
        <select id="pf-bm" aria-label="${t('bdayMonth')}"><option value="0">${t('bdayMonth')}</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${full.bday_month === i + 1 ? 'selected' : ''}>${esc(ui.birthdayText(1, i + 1).replace(/^1\s*/, ''))}</option>`).join('')}</select>
        <input id="pf-by" type="number" min="1900" max="2100" placeholder="${t('bdayYear')}" value="${full.bday_year || ''}" style="width:9em"></div></div>
      <button class="primary" id="pf-save">${t('save')}</button></div>`;
    el.querySelector('#pf-save').onclick = async () => {
      const f = el.querySelector('#pf-first').value.trim(), l = el.querySelector('#pf-last').value.trim(), a = el.querySelector('#pf-about').value.trim();
      const bd = Number(el.querySelector('#pf-bd').value), bm = Number(el.querySelector('#pf-bm').value), by = Number(el.querySelector('#pf-by').value) || 0;
      const bdOk = bd && bm ? bd <= new Date(Date.UTC(2000, bm, 0)).getUTCDate() : !bd && !bm;
      if (!bdOk) { toast(t('birthday') + ': ' + t('bdayDay') + ' / ' + t('bdayMonth')); return; }
      const bdChanged = bd !== (full.bday_day || 0) || bm !== (full.bday_month || 0) || by !== (full.bday_year || 0);
      try { await tg.updateProfile(core, s, f, l, a); if (bdChanged) await tg.updateBirthday(core, s, bd, bm, by); if (peer(st.me)) peer(st.me).name = [f, l].filter(Boolean).join(' '); toast(t('save') + ' ✓'); showSettings('main'); } catch (err) { toast(err.message); }
    };
  }
  const phf = el.querySelector('#ph-file');
  if (phf) phf.onchange = async () => {
    const f = phf.files[0]; if (!f) return;
    try {
      await tg.setProfilePhoto(core, s, new Uint8Array(await (f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer())), (n, total) => toast(`${t('uploading')} ${Math.round(100 * n / total)}%`));
      const full = await tg.fullUser(core, s); addPeers(full.peers); toast(t('changePhoto') + ' ✓'); showSettings('main');
    } catch (err) { toast(err.message); }
  };
  fillAvatars(el);
  for (const b of el.querySelectorAll('[data-go]')) b.onclick = () => showSettings(b.dataset.go);
  for (const b of el.querySelectorAll('[data-back]')) b.onclick = () => b.dataset.back ? showSettings(b.dataset.back) : (el.hidden = true);
}

// ---------- wiring ----------
let toastTimer;
/// Server errors people can act on, in their words (the rest stay as the server wrote them).
function friendly(msg) {
  const m = /FLOOD(?:_PREMIUM)?_WAIT_(\d+)/.exec(msg || '');
  if (m) { const sec = Number(m[1]); return sec < 120 ? t('floodSec', sec) : t('floodMin', Math.ceil(sec / 60)); }
  const known = { CHAT_WRITE_FORBIDDEN: 'errWriteForbidden', USER_BANNED_IN_CHANNEL: 'errBanned', CHAT_ADMIN_REQUIRED: 'errAdminRequired', PEER_FLOOD: 'errPeerFlood',
    MESSAGE_TOO_LONG: 'errTooLong', USERNAME_OCCUPIED: 'usernameTaken', CHANNELS_TOO_MUCH: 'errTooManyChannels', SLOWMODE_WAIT: 'errSlowmode' };
  for (const [code, key] of Object.entries(known)) if ((msg || '').includes(code)) return t(key);
  return msg;
}
function toast(msg) { const el = $('toast'); el.textContent = friendly(msg); el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2500); }

let wired = false;
function wire() {
  if (wired) return; wired = true;
  $('menu-btn').onclick = (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; };
  for (const b of $('menu').querySelectorAll('[data-act]')) b.onclick = () => {
    closePopups();
    ({ saved: () => openChat(st.me), contacts: () => showSettings('contacts'), archive: () => showArchive(true), settings: () => showSettings(), logout, lock: () => lockApp(),
      night: () => { prefs.theme = document.documentElement.dataset.theme === 'light' ? 'blood' : 'light'; savePrefs(); } })[b.dataset.act]();
  };
  $('archive-bar').querySelector('.back').onclick = () => showArchive(false);
  $('archive-gear').onclick = () => archiveSettings();
  $('archive-bar').oncontextmenu = (e) => { e.preventDefault(); folderMenu(e, (d) => d.folder === 1); };
  let deb; $('search').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => runSearch(e.target.value.trim()), 250); };
  $('search-back').onclick = () => { $('search').value = ''; runSearch('', { close: true }); };
  $('topic-back').onclick = () => { if (st.savedPeer) { openChat(st.me); showSavedChats(); } else if (st.open) showTopics(st.open); };
  $('saved-chats-btn').onclick = () => showSavedChats();
  $('chat-back').onclick = () => { $('main').classList.remove('open'); st.open = null; renderChats(); };
  $('info-btn').onclick = showInfo; $('chat-head').querySelector('.who').onclick = showInfo;
  $('chat-search-btn').onclick = () => { $('chat-search').hidden = false; $('chat-search-from').hidden = !isGroup(st.open); $('chat-search-q').focus(); };
  $('chat-search-from').onclick = pickSearchFrom;
  $('chat-search').querySelector('.close').onclick = () => { $('chat-search').hidden = true; $('chat-search-q').value = ''; chatSearchHits = []; $('chat-search-n').textContent = ''; st.searchFrom = null; $('chat-search-who').hidden = true; };
  let cdeb; $('chat-search-q').oninput = (e) => { clearTimeout(cdeb); cdeb = setTimeout(() => runChatSearch(e.target.value.trim()), 300); };
  $('chat-search-q').onkeydown = (e) => { if (e.key === 'Enter' && chatSearchHits.length) { chatSearchAt = (chatSearchAt + 1) % chatSearchHits.length; $('chat-search-n').textContent = `${chatSearchAt + 1} / ${chatSearchHits.length}`; jumpTo(chatSearchHits[chatSearchAt]); } };
  $('jump-at').onclick = nextMention;
  $('jump-react').onclick = nextReaction;
  $('msgs-wrap').onscroll = () => { updateJump(); if ($('msgs-wrap').scrollTop < 200) loadOlder(); if (st.atBottom) markRead(); };
  $('jump').onclick = () => { if (cache(st.open).detached) { cache(st.open).byId.clear(); cache(st.open).loaded = false; openChat(st.open); } else { $('msgs-wrap').scrollTop = $('msgs-wrap').scrollHeight; } };
  $('bar').querySelector('.close').onclick = () => { if (st.edit) $('text').value = ''; st.reply = null; st.edit = null; showBar(); };
  $('composer').onsubmit = (e) => { e.preventDefault(); send(); };
  for (const b of $('fmt-bar').querySelectorAll('[data-fmt]')) {
    b.onmousedown = (e) => e.preventDefault(); // keep the selection in the composer
    b.onclick = () => { b.dataset.fmt === 'link' ? askLink() : wrapSelection(b.dataset.fmt); updateFmtBar(); };
  }
  for (const ev of ['select', 'mouseup', 'keyup', 'blur']) $('text').addEventListener(ev, () => setTimeout(updateFmtBar, 0));
  $('text').addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    const kind = !e.shiftKey && key === 'b' ? 'bold' : !e.shiftKey && key === 'i' ? 'italic' : e.shiftKey && key === 'x' ? 'strike' : e.shiftKey && key === 'm' ? 'code' : e.shiftKey && key === 'p' ? 'spoiler' : !e.shiftKey && key === 'k' ? 'link' : '';
    if (!kind || $('text').selectionStart === $('text').selectionEnd) return;
    e.preventDefault(); kind === 'link' ? askLink() : wrapSelection(kind);
  });
  $('text').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && prefs.enter) { e.preventDefault(); send(); }
    if (e.key === 'Escape') { st.reply = null; st.edit = null; showBar(); if (st.rec) { st.rec.recorder.stop(); st.rec = null; } }
    if (e.key === 'ArrowUp' && !$('text').value) { const mine = sorted(st.open).filter((m) => m.out && m.text).at(-1); if (mine) { e.preventDefault(); startEdit(mine.id); } }
  };
  $('text').oninput = () => { grow(); updateSendButton(); mentionPicker(); commandPicker(); inlinePicker(); suggestStickers(); linkBar(); const now = Date.now(); if (st.open && now - st.lastTyping > 5000) { st.lastTyping = now; tg.typing(core, s, peer(st.open) || { is_self: true }).catch(() => {}); } };
  $('attach-btn').onclick = (e) => { e.stopPropagation(); const m = $('attach-menu'), open = m.hidden; closePopups(); m.hidden = !open; };
  for (const b of $('attach-menu').querySelectorAll('[data-att]')) b.onclick = (e) => {
    e.stopPropagation(); $('attach-menu').hidden = true;
    const f = $('file');
    ({ media: () => { f.accept = 'image/*,video/*'; f.click(); }, file: () => { f.accept = ''; f.click(); }, poll: newPollSheet, geo: shareLocation, contact: shareContact })[b.dataset.att]();
  };
  $('file').onchange = () => { const f = [...$('file').files]; $('file').value = ''; attach(f); };
  $('chat').ondragover = (e) => { e.preventDefault(); };
  $('chat').ondrop = (e) => { e.preventDefault(); attach([...(e.dataTransfer?.files || [])]); };
  $('text').onpaste = (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length && st.open && canWrite(st.open)) { e.preventDefault(); attach(files); } };
  renderEmoji();
  for (const tab of $('emoji').querySelectorAll('[data-tab]')) tab.onclick = (e) => { e.stopPropagation();
    for (const x of $('emoji').querySelectorAll('[data-tab]')) x.classList.toggle('on', x === tab);
    $('emoji-grid').hidden = tab.dataset.tab !== 'emoji'; $('sticker-grid').hidden = tab.dataset.tab !== 'stickers'; $('gif-grid').hidden = tab.dataset.tab !== 'gifs';
    if (tab.dataset.tab === 'stickers') showStickers(); if (tab.dataset.tab === 'gifs') showGifs(); };
  $('select-bar').querySelector('.close').onclick = () => { st.selected = null; updateSelect(); };
  $('sel-fwd').onclick = () => forwardMsg([...st.selected]);
  $('sel-del').onclick = () => deleteSelected();
  $('mic').onclick = () => toggleRecording();
  $('date-jump').onclick = (e) => { if (e.target.id !== 'date-jump-v') { const i = $('date-jump-v'); i.max = new Date().toISOString().slice(0, 10); i.showPicker?.() ?? i.click(); } };
  $('date-jump-v').onchange = () => jumpToDate($('date-jump-v').value);
  $('kb-toggle').onclick = () => {
    const k = st.open, m = [...sorted(k)].reverse().find((x) => !x.out && x.buttons?.[0]?.[0]?.kind === 'reply'); if (!m) return;
    st.kbHidden ||= {}; st.kbHidden[k] = st.kbHidden[k] === m.id ? 0 : m.id; renderReplyKeyboard(k, sorted(k));
  };
  $('send').oncontextmenu = (e) => {
    e.preventDefault(); const ctx = $('ctx');
    ctx.innerHTML = `<button data-a="silent">🔕 ${t('sendSilent')}</button><button data-a="later">📅 ${t('sendLater')}</button>`;
    ctx.hidden = false; ctx.style.left = Math.max(0, e.clientX - 200) + 'px'; ctx.style.top = Math.max(0, e.clientY - 90) + 'px';
    ctx.querySelector('[data-a="later"]').onclick = () => { closePopups(); scheduleSend(); };
    ctx.querySelector('[data-a="silent"]').onclick = () => { closePopups(); send({ silent: true }); };
  };
  $('link-bar').querySelector('.close').onclick = () => { st.noPreview = $('text').value.match(URL_RE)?.[0] || null; $('link-bar').hidden = true; };
  $('sched-btn').onclick = () => showScheduled();
  $('new-btn').onclick = (e) => { e.stopPropagation(); $('new-menu').hidden = !$('new-menu').hidden; };
  for (const b of $('new-menu').querySelectorAll('[data-new]')) b.onclick = () => newChat(b.dataset.new);
  $('emoji-btn').onclick = (e) => { e.stopPropagation(); $('emoji').hidden = !$('emoji').hidden; };
  $('mute-btn').onclick = () => peer(st.open)?.left ? joinOpen() : setMuted(st.open, !st.dialogs.get(st.open)?.muted);
  $('chats').onscroll = () => { const c = $('chats'); if (c.scrollTop + c.clientHeight > c.scrollHeight - 300 && st.more[st.folder] && !st.loadingMore) { st.loadingMore = true; loadDialogs(st.folder, true).finally(() => { st.loadingMore = false; }); } };
  document.addEventListener('click', (e) => { if (!e.target.closest('.popup')) closePopups(); });
  document.addEventListener('keydown', onShortcut);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) markRead(); });
  globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyPrefs);
}

// For the offline test: a few internals it drives directly.
T.app = { st, idleTick, watchBattery, renderAccounts, openUsername, archiveSettings, friendly, refreshMedia, jumpToDate, renderEmoji, scheduleSend, showScheduled, openChat, showCtx, chatCtx, applyEvents, runSearch, showSettings, attach, showInfo, prefs, newChat, showStickers, showGifs };
T.done = boot();
