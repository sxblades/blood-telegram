// Offline test of the sign-in flow in tgflow.mjs (what tg.mjs and the page run) against FakeDC:
// initConnection, PHONE_MIGRATE to another DC, code, 2FA via SRP, a saved session reused from a
// new connection, chats, history, a photo from another DC, sending, a pushed update, the service chat.
// Usage: node check_login.mjs tgproto.wasm
import fs from 'node:fs';
import { loadCore } from './tgclient.mjs';
import { login, openDc, dialogs, sendText, history, events, serviceMessages, loginCode, mediaLoader } from './tgflow.mjs';
import { FakeDC } from './fake_dc.mjs';
import { encode } from './fake_world.mjs';

const dc = new FakeDC();
const wasm = fs.readFileSync(process.argv[2]);
const fake = async () => { const core = await loadCore(wasm);
  core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
  return core; };
const answers = { phone: '+1 555 0100', code: dc.code, password: dc.password };
const opts = { WebSocket: dc.socketClass(), urlFor: (n) => `wss://fake/dc${n}`, extraPrime: dc.P, log: (m) => console.log('  ' + m) };
const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };

let core = await fake();
const r = await login({ core, ...opts, apiId: 12345, apiHash: 'fakehash', ask: async (k) => answers[k] });
check('signed in as Ada after PHONE_MIGRATE and 2FA', r.dc === 4 && r.user.startsWith('user\t1000\tAda') && dc.log.includes('PHONE_MIGRATE') && dc.log.includes('checkPassword') && dc.apiId === 12345);
const savedKey = Buffer.from(r.s.authKey); r.s.close();

core = await fake();
const { s } = await openDc({ core, ...opts, dc: r.dc, apiId: 12345, authKey: savedKey });
const d = await dialogs(core, s);
const peer = (k) => d.peers.find((p) => p.key === k);
check('chat list: newest first, names, unread, muted, archive kept apart',
  d.me === 'u1000' && d.dialogs[0].peer === 'u42' && peer('u42').name === 'Grace' && d.dialogs[0].unread === 2 && d.dialogs.find((x) => x.peer === 'h100').muted && !d.dialogs.some((x) => x.peer === 'h200'));
const arch = await dialogs(core, s, { folder: 1 });
check('archive folder holds the old group', arch.dialogs.length === 1 && arch.dialogs[0].peer === 'h200' && peer('h100').broadcast);

const h = await history(core, s, peer('u42'));
console.log('history:', h.messages.map((m) => `${m.out ? 'me' : m.from}: ${m.media ? '[' + m.media.type + '] ' : ''}${m.text}`).join(' | '));
check('history newest first; own messages marked even without the out flag', h.messages.map((m) => m.out).join() === 'false,true,false,true' && h.messages[0].media?.type === 'photo');

const fileKeys = new Map(), keys = { get: (n) => fileKeys.get(n), set: (n, k) => fileKeys.set(n, Uint8Array.from(k)) };
const mopts = { core, WebSocket: opts.WebSocket, home: s, homeDc: r.dc, apiId: 12345, urlFor: opts.urlFor, extraPrime: opts.extraPrime, keys, log: opts.log };
let media = mediaLoader(mopts);
const jpeg = await media.photo(h.messages[0].media);
check('photo from DC2 in two chunks after export/import', Buffer.from(jpeg).equals(dc.photo) && dc.fileChunks === 2 && dc.log.includes('importAuthorization'));
media.close();
const imports = dc.log.filter((x) => x === 'importAuthorization').length;
media = mediaLoader(mopts);
check('a later visit reuses the DC2 key', Buffer.from(await media.photo(h.messages[0].media)).equals(dc.photo) && dc.log.filter((x) => x === 'importAuthorization').length === imports);
media.close();

const sent = await sendText(core, s, { is_self: true }, 'Привет из Blood');
check('send to Saved Messages returns the new id', sent.events[0]?.kind === 'sent' && dc.sent.at(-1)[1] === 'Привет из Blood');

const pushed = events(core, encode({ _: 'updateShortMessage', id: 50, user_id: 42n, message: 'hey', pts: 1, pts_count: 1, date: 5 }));
check('pushed updateShortMessage becomes a new-message event', pushed.events[0].kind === 'new' && pushed.events[0].msg.peer === 'u42' && pushed.events[0].msg.text === 'hey');

const svc = await serviceMessages(core, s);
check('newest login code from the service chat', loginCode(svc[0].text) === '54321');
s.close();
console.log(fails.length ? 'LOGIN FLOW FAIL' : 'LOGIN FLOW OK');
process.exit(fails.length ? 1 : 0);
