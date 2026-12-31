// Browser UI for blood-telegram. Every MTProto step runs in tgproto.wasm (Blood);
// this file only draws, keeps the session in localStorage and owns the WebSocket.
import { loadCore } from '../js/tgclient.mjs';
import { login, openDc, dialogs, history, sendText, newMessages, peerKey, mediaLoader } from '../js/tgflow.mjs';

const KEY = 'blood-telegram:session', API = 'blood-telegram:api', MEDIA = 'blood-telegram:media-keys';
const $ = (id) => document.getElementById(id);
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const time = (d) => new Date(d * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));

// Test seam: js/check_app.mjs sets this to run the page against FakeDC. Unset in a real browser.
const T = globalThis.__bloodTest || {};
const WS = T.WebSocket || globalThis.WebSocket;
const net = { urlFor: T.urlFor, extraPrime: T.extraPrime };

let core, s, media, chats = [], open = null;

async function boot() {
  core = T.core ? await T.core() : await loadCore(await (await fetch('../tgproto.wasm')).arrayBuffer());
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved) return start(saved).catch((err) => { console.error(err); showLogin('Saved session failed: ' + err.message); });
  showLogin();
}

// ---------- sign-in ----------
function showLogin(msg = '') {
  $('main').hidden = true; $('login').hidden = false;
  const log = (m) => { $('login-log').textContent += m + '\n'; };
  if (msg) log(msg);
  const api = JSON.parse(localStorage.getItem(API) || 'null');
  const fApi = $('f-api'), fAsk = $('f-ask');
  fApi.hidden = false; $('import').hidden = false; fAsk.hidden = true;
  if (api) { fApi.elements.apiId.value = api.apiId; fApi.elements.apiHash.value = api.apiHash; }
  $('import-file').value = '';
  $('import-file').onchange = async () => {
    const f = $('import-file').files[0]; if (!f) return;
    try {
      const st = parseSession(await readText(f));
      fApi.hidden = true; $('import').hidden = true;
      log(`importing session for DC${st.dc}`);
      localStorage.setItem(KEY, JSON.stringify(st)); localStorage.removeItem(MEDIA);
      await start(st);
    } catch (err) { localStorage.removeItem(KEY); log('import failed: ' + err.message); fApi.hidden = false; $('import').hidden = false; }
  };
  fApi.onsubmit = async (ev) => {
    ev.preventDefault();
    const apiId = Number(fApi.elements.apiId.value.trim()), apiHash = fApi.elements.apiHash.value.trim();
    localStorage.setItem(API, JSON.stringify({ apiId, apiHash }));
    fApi.hidden = true; $('import').hidden = true;
    const labels = { phone: 'Phone number (international format)', code: 'Code from Telegram', password: '2FA password' };
    const ask = (kind, how) => new Promise((ok) => {
      fAsk.hidden = false; $('ask-label').firstElementChild.textContent = labels[kind] + (how ? ` (sent via ${how})` : '');
      fAsk.elements.v.type = kind === 'password' ? 'password' : 'text'; fAsk.elements.v.value = ''; fAsk.elements.v.focus();
      fAsk.onsubmit = (e2) => { e2.preventDefault(); fAsk.hidden = true; ok(fAsk.elements.v.value); };
    });
    try {
      const r = await login({ core, WebSocket: WS, ...net, apiId, apiHash, ask, log });
      const st = { dc: r.dc, apiId, authKey: hex(r.s.authKey) };
      localStorage.setItem(KEY, JSON.stringify(st)); localStorage.removeItem(MEDIA);
      const [, , first, last] = r.user.split('\t');
      log(`signed in as ${first} ${last}`);
      r.s.close();
      await start(st);
    } catch (err) { log('error: ' + err.message); fApi.hidden = false; $('import').hidden = false; }
  };
}

// session.json written by js/tg.mjs login: { dc, apiId, authKey: 512 hex digits }.
function parseSession(text) {
  let st; try { st = JSON.parse(text); } catch { throw new Error('not a JSON file'); }
  if (!st || !Number.isInteger(st.dc) || st.dc < 1 || st.dc > 5) throw new Error('no valid "dc" (1 to 5)');
  if (!Number.isInteger(st.apiId) || st.apiId <= 0) throw new Error('no valid "apiId"');
  if (typeof st.authKey !== 'string' || !/^[0-9a-f]{512}$/i.test(st.authKey)) throw new Error('no valid "authKey" (256 bytes in hex)');
  return { dc: st.dc, apiId: st.apiId, authKey: st.authKey.toLowerCase() };
}
const readText = (f) => f.text ? f.text() : new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsText(f); });

// ---------- main view ----------
async function start(st) {
  const { s: sess } = await openDc({ core, WebSocket: WS, ...net, dc: st.dc, apiId: st.apiId, authKey: unhex(st.authKey), onUpdate, log: (m) => console.log(m) });
  s = sess;
  // Auth keys for the DCs that hold files, signed in from this session; kept so the next visit skips that step.
  const stored = () => JSON.parse(localStorage.getItem(MEDIA) || '{}');
  const keys = { get: (dc) => stored()[dc] && unhex(stored()[dc]), set: (dc, k) => localStorage.setItem(MEDIA, JSON.stringify({ ...stored(), [dc]: hex(k) })) };
  media = mediaLoader({ core, WebSocket: WS, ...net, home: s, homeDc: st.dc, apiId: st.apiId, keys, log: (m) => console.log(m) });
  $('login').hidden = true; $('main').hidden = false;
  $('logout').onclick = () => { localStorage.removeItem(KEY); localStorage.removeItem(MEDIA); media.close(); s.close(); location.reload(); };
  await loadChats();
}

async function loadChats() {
  const t = performance.now();
  chats = await dialogs(core, s, 50);
  $('stat').textContent = `${chats.length} chats · request + Blood decode ${(performance.now() - t).toFixed(0)} ms`;
  drawChats();
}

function drawChats() {
  $('chats').innerHTML = chats.map((d, i) => `<li data-i="${i}" class="${open && peerKey(open) === peerKey(d) ? 'on' : ''}">
    <span class="t">${esc(d.title || '[' + d.kind + ' ' + d.id + ']')}</span>${d.unread ? `<span class="u">${d.unread}</span>` : '<span></span>'}
    <span class="l">${esc(d.last || '')}</span></li>`).join('');
  for (const li of $('chats').children) li.onclick = () => openChat(chats[Number(li.dataset.i)]);
}

async function openChat(d) {
  open = d; d.unread = 0; drawChats();
  $('main').classList.add('open');
  $('title').textContent = d.title || d.kind; $('sub').textContent = d.kind;
  $('msgs').innerHTML = '<li class="muted">loading…</li>';
  $('composer').hidden = false; $('text').focus();
  const t = performance.now();
  const list = await history(core, s, d, 50);
  $('sub').textContent = `${d.kind} · ${list.length} messages in ${(performance.now() - t).toFixed(0)} ms`;
  $('msgs').innerHTML = '';
  for (const m of list.reverse()) drawMsg(m);
}

const mb = (n) => n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const dur = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
function mediaLabel(m) {
  if (m.type === 'other') return `[${m.label}]`;
  if (m.type === 'photo') return '[photo]';
  const name = { voice: 'voice', round: 'video message', video: 'video', audio: 'audio', sticker: 'sticker', gif: 'GIF', file: 'file' }[m.kind] || 'file';
  const parts = [m.kind === 'file' || m.kind === 'audio' ? (m.name || name) : name];
  if (m.duration) parts.push(dur(m.duration));
  if (m.kind !== 'sticker') parts.push(mb(m.bytes));
  return `[${parts.join(' · ')}]`;
}

// Photos download one or two at a time so a long history doesn't flood the connection.
const queue = []; let running = 0;
function fetchPhoto(m, box) {
  queue.push([m, box]); pump();
}
function pump() {
  while (running < 2 && queue.length) {
    const [m, box] = queue.shift(); running++;
    media.photo(m).then((bytes) => {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      img.alt = 'photo'; box.textContent = ''; box.appendChild(img); box.classList.add('done');
    }).catch((err) => { box.textContent = 'photo did not load: ' + err.message; })
      .finally(() => { running--; pump(); });
  }
}

function drawMsg(m) {
  const li = document.createElement('li');
  if (m.out) li.className = 'out';
  const who = !m.out && open && open.kind !== 'user' && m.fromName ? `<span class="who">${esc(m.fromName)}</span>` : '';
  const label = m.media && m.media.type !== 'photo' ? `<span class="media">${esc(mediaLabel(m.media))}</span>${m.text ? '\n' : ''}` : '';
  li.innerHTML = `${who}${label}${esc(m.text)}<span class="time">${time(m.date)}</span>`;
  if (m.media?.type === 'photo') {
    const box = document.createElement('div');
    box.className = 'photo'; box.textContent = 'loading photo…';
    box.style.aspectRatio = `${m.media.w} / ${m.media.h}`;
    li.prepend(box);
    if (who) li.prepend(li.querySelector('.who'));
    fetchPhoto(m.media, box);
  }
  $('msgs').appendChild(li);
  li.scrollIntoView?.({ block: 'end' });
}

function onUpdate(data) {
  for (const m of newMessages(core, data)) {
    const d = chats.find((c) => peerKey(c) === m.peer);
    if (d) { d.last = m.text; if (!(open && peerKey(open) === m.peer) && !m.out) d.unread++; chats = [d, ...chats.filter((c) => c !== d)]; }
    if (open && peerKey(open) === m.peer) drawMsg(m);
  }
  drawChats();
}

$('composer').onsubmit = async (ev) => {
  ev.preventDefault();
  const text = $('text').value.trim(); if (!text || !open) return;
  $('text').value = '';
  drawMsg({ out: true, text, date: Date.now() / 1000 });
  try { await sendText(core, s, open, text); open.last = text; drawChats(); }
  catch (err) { drawMsg({ out: false, text: 'not sent: ' + err.message, date: Date.now() / 1000 }); }
};
$('text').onkeydown = (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('composer').requestSubmit(); } };

T.done = boot();
