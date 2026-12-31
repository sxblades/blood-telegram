// Offline test of the browser UI (web/app.html + web/app.mjs) in jsdom against FakeDC:
// sign-in form, chat list, opening a chat, sending, a pushed incoming message, and a reload
// that reuses the session saved in localStorage.
// Usage: node check_app.mjs tgproto.wasm /path/to/node_modules   (any node_modules that has jsdom)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCore } from './tgclient.mjs';
import { FakeDC } from './fake_dc.mjs';

const { JSDOM } = createRequire(path.join(process.argv[3], 'x.js'))('jsdom');
const html = fs.readFileSync(new URL('../web/app.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '')
  // Inline the stylesheet so jsdom applies it and the visibility checks see the real cascade.
  .replace(/<link rel="stylesheet" href="app.css">/, () => `<style>${fs.readFileSync(new URL('../web/app.css', import.meta.url), 'utf8')}</style>`);
const dom = new JSDOM(html, { url: 'http://localhost/web/app.html' });
const w = dom.window;
Object.assign(globalThis, { document: w.document, localStorage: w.localStorage, FileReader: w.FileReader });
let reloaded = 0; globalThis.location = { reload: () => reloaded++ };

const dc = new FakeDC();
const wasm = fs.readFileSync(process.argv[2]);
globalThis.__bloodTest = { WebSocket: dc.socketClass(), urlFor: (n) => `wss://fake/dc${n}`, extraPrime: dc.P,
  core: async () => { const core = await loadCore(wasm);
    core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
    return core; } };

const $ = (id) => w.document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 15000) { for (let t = 0; t < ms; t += 20) { if (f()) return; await sleep(20); } throw new Error('timed out waiting for ' + what); }
const submit = (form) => form.dispatchEvent(new w.Event('submit', { cancelable: true }));
const shown = (el) => { for (let e = el; e; e = e.parentElement) if (w.getComputedStyle(e).display === 'none') return false; return true; };
const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };

await import('../web/app.mjs');
await until('login screen', () => !$('login').hidden);
check('fresh browser shows only the api_id/api_hash step', shown($('f-api')) && !shown($('f-ask')) && !shown($('main')) && !shown($('composer')));
$('f-api').elements.apiId.value = '12345'; $('f-api').elements.apiHash.value = 'fakehash'; submit($('f-api'));
for (const [label, value] of [['Phone', '+1 555 0100'], ['Code', dc.code], ['2FA', dc.password]]) {
  await until(label + ' prompt', () => !$('f-ask').hidden && $('ask-label').textContent.includes(label));
  check(label + ' step is the only one on screen', shown($('f-ask')) && !shown($('f-api')) && !shown($('import')));
  $('f-ask').elements.v.value = value; submit($('f-ask'));
}
await until('chat list', () => !$('main').hidden && $('chats').children.length > 0);
check('signed in after PHONE_MIGRATE and 2FA', dc.log.includes('PHONE_MIGRATE') && dc.log.includes('checkPassword'));
check('main view replaces the sign-in screen', shown($('main')) && !shown($('login')) && !shown($('composer')));
check('chat list shows Grace', $('chats').textContent.includes('Grace'));
check('session saved locally', JSON.parse(w.localStorage.getItem('blood-telegram:session')).dc === 4);

$('chats').children[0].dispatchEvent(new w.Event('click'));
await until('history', () => $('msgs').querySelectorAll('li:not(.muted)').length === 4);
const items = [...$('msgs').children];
check('history oldest first; own messages on the right, also one sent from another device without the out flag',
  items.map((li) => li.className).join(',') === 'out,,out,' && items[0].textContent.startsWith('с другого устройства'));
await until('photo', () => $('msgs').querySelector('.photo img'), 30000);
const img = $('msgs').querySelector('.photo img');
const got = Buffer.from(await (await fetch(img.src)).arrayBuffer());
check('photo from DC2 shows as an image with the right bytes', img.src.startsWith('blob:') && got.equals(dc.photo) && dc.log.includes('importAuthorization'));
check('photo caption stays under the picture', items[3].textContent.includes('смотри'));
check('DC2 key kept for the next visit', Object.keys(JSON.parse(w.localStorage.getItem('blood-telegram:media-keys'))).join() === '2');

$('text').value = 'Пишу из браузера'; submit($('composer'));
await until('send', () => dc.sent.length === 1);
check('sendMessage went to Grace (inputPeerUser 42) with the text', dc.sent[0][0] === 0xdde8a54c && dc.sent[0][2] === 42n && dc.sent[0][1] === 'Пишу из браузера');

// The server pushes updateShortMessage from user 42 (Grace) while the chat is open.
dc.push(Buffer.concat([Buffer.from([0xf8, 0xc7, 0x3b, 0x31]), Buffer.alloc(4), Buffer.from([9, 0, 0, 0]), Buffer.from([42, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([3, 0x68, 0x65, 0x79]), Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 0x50, 0x5a, 0x55, 0x69])]));
await until('pushed message', () => $('msgs').lastElementChild.textContent.startsWith('hey'));
check('incoming message appears in the open chat', true);
check('chat preview shows the new message', $('chats').children[0].textContent.includes('hey'));

// Reload: a fresh copy of the page must skip the sign-in form and reuse the saved key.
const before = dc.log.filter((x) => x === 'req_pq_multi').length, codes = dc.log.filter((x) => x === 'sendCode').length;
for (const id of ['chats', 'msgs']) $(id).innerHTML = '';
$('main').hidden = true;
await import('../web/app.mjs?reload');
await until('chat list after reload', () => !$('main').hidden && $('chats').children.length > 0);
check('reload reuses the saved key (no new handshake, no new code)', dc.log.filter((x) => x === 'req_pq_multi').length === before && dc.log.filter((x) => x === 'sendCode').length === codes);

const saved = w.localStorage.getItem('blood-telegram:session');
$('logout').dispatchEvent(new w.Event('click'));
check('log out forgets the session and the file keys', w.localStorage.getItem('blood-telegram:session') === null && w.localStorage.getItem('blood-telegram:media-keys') === null && reloaded === 1);

// Import the session.json that js/tg.mjs login writes (same shape) on a fresh page: no code, no new handshake.
for (const id of ['chats', 'msgs', 'login-log']) $(id).textContent = '';
$('main').hidden = true;
await import('../web/app.mjs?import');
await until('login screen again', () => !$('login').hidden && shown($('import')));
const pick = (text) => { Object.defineProperty($('import-file'), 'files', { configurable: true, value: [new w.File([text], 'session.json', { type: 'application/json' })] }); $('import-file').dispatchEvent(new w.Event('change')); };
pick('{"dc": 4, "apiId": 12345, "authKey": "abcd"}');
await until('import error', () => $('login-log').textContent.includes('import failed'));
check('a broken session.json is refused and nothing is stored', w.localStorage.getItem('blood-telegram:session') === null && shown($('f-api')));
const hs = dc.log.filter((x) => x === 'req_pq_multi').length, sc = dc.log.filter((x) => x === 'sendCode').length;
pick(saved);
await until('chat list after import', () => shown($('main')) && $('chats').children.length > 0);
check('imported session opens the chats with no code and no new handshake', dc.log.filter((x) => x === 'req_pq_multi').length === hs && dc.log.filter((x) => x === 'sendCode').length === sc);
check('imported session is kept for the next visit', JSON.parse(w.localStorage.getItem('blood-telegram:session')).authKey === JSON.parse(saved).authKey);

console.log(fails.length ? 'APP FAIL' : 'APP OK');
process.exit(fails.length ? 1 : 0);
