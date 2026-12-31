// Offline test of the whole sign-in flow in tgflow.mjs (what tg.mjs runs) against FakeDC:
// initConnection, PHONE_MIGRATE to another DC, code, 2FA via SRP, a saved session reused
// from a new connection, dialogs and sending to Saved Messages.
// Usage: node check_login.mjs tgproto.wasm
import fs from 'node:fs';
import { loadCore } from './tgclient.mjs';
import { login, openDc, dialogs, sendText, history, newMessages, peerKey, serviceMessages, loginCode, mediaLoader } from './tgflow.mjs';
import { FakeDC } from './fake_dc.mjs';

const dc = new FakeDC();
const wasm = fs.readFileSync(process.argv[2]);
const fake = async () => { const core = await loadCore(wasm);
  core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
  return core; };
const answers = { phone: '+1 555 0100', code: dc.code, password: dc.password };
const opts = { WebSocket: dc.socketClass(), urlFor: (n) => `wss://fake/dc${n}`, extraPrime: dc.P, log: (m) => console.log('  ' + m) };

let core = await fake();
const r = await login({ core, ...opts, apiId: 12345, apiHash: 'fakehash', ask: async (k) => answers[k] });
console.log('login:', r.user.replace(/\t/g, ' | '), 'on DC' + r.dc);
const savedKey = Buffer.from(r.s.authKey); r.s.close();

core = await fake();
const { s } = await openDc({ core, ...opts, dc: r.dc, apiId: 12345, authKey: savedKey });
const list = await dialogs(core, s);
console.log('dialogs:', list.map((d) => `${d.title}: ${d.last} (${d.unread} unread)`).join('; '));
const hist = await history(core, s, list[0]);
console.log('history:', hist.map((m) => `${m.out ? 'me' : m.fromName || m.from}: ${m.media ? '[' + m.media.type + '] ' : ''}${m.text}`).join(' | '));
// The photo lives on DC2 while the account is on DC4: export/import authorization, then two 512 KB chunks.
const fileKeys = new Map(), keys = { get: (n) => fileKeys.get(n), set: (n, k) => fileKeys.set(n, Uint8Array.from(k)) };
const mopts = { core, WebSocket: opts.WebSocket, home: s, homeDc: r.dc, apiId: 12345, urlFor: opts.urlFor, extraPrime: opts.extraPrime, keys, log: opts.log };
let media = mediaLoader(mopts);
const jpeg = await media.photo(hist[0].media);
console.log(`photo: ${jpeg.length} bytes from DC${hist[0].media.dc} in ${dc.fileChunks} chunks`);
media.close();
// A later visit reuses the DC2 key: no second export/import.
const imports = dc.log.filter((x) => x === 'importAuthorization').length;
media = mediaLoader(mopts);
const again = await media.photo(hist[0].media);
const reused = Buffer.from(again).equals(dc.photo) && dc.log.filter((x) => x === 'importAuthorization').length === imports;
console.log('photo again with the saved DC2 key:', reused ? 'no new sign-in' : 'SIGNED IN AGAIN');
media.close();
await sendText(core, s, { kind: 'self' }, 'Привет из Blood');
// An updateShortMessage as the server would push it.
const upd = Buffer.concat([Buffer.from([0xf8, 0xc7, 0x3b, 0x31]), Buffer.alloc(4), Buffer.from([9, 0, 0, 0]), Buffer.from([42, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([3, 0x68, 0x65, 0x79]), Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 0x50, 0x5a, 0x55, 0x69])]);
const live = newMessages(core, upd);
console.log('pushed update:', JSON.stringify(live));
const svc = await serviceMessages(core, s, [...list, { kind: 'user', id: 777000n, accessHash: 5n }]);
console.log('service chat:', svc.map((m) => m.text).join(' | '), '-> code', loginCode(svc[0].text));
let noService = ''; try { await serviceMessages(core, s, list); } catch (err) { noService = err.message; }
s.close();

console.log('server saw:', dc.log.join(' -> '));
const ok = svc.length === 1 && loginCode(svc[0].text) === '54321' && noService.includes('777000') && hist.length === 4 && hist[0].media?.type === 'photo' && hist[0].media.w === 800 && !hist[0].out && hist[1].out && hist[2].fromName === 'Grace' && hist[2].text === 'Привет из Blood' && hist[3].out
  && Buffer.from(jpeg).equals(dc.photo) && dc.fileChunks === 4 && reused && dc.log.includes('importAuthorization') && peerKey(list[0]) === 'u42'
  && live.length === 1 && live[0].peer === 'u42' && live[0].text === 'hey' && r.dc === 4 && r.user.startsWith('user\t777000\tAda') && list.length === 1 && list[0].title === 'Grace' && list[0].last === 'Привет из Blood'
  && dc.sent.length === 1 && dc.sent[0][1] === 'Привет из Blood' && dc.log.includes('PHONE_MIGRATE') && dc.log.includes('checkPassword') && dc.apiId === 12345;
console.log(ok ? 'LOGIN FLOW OK' : 'LOGIN FLOW FAIL');
process.exit(ok ? 0 : 1);
