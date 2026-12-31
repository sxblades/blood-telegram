// Offline test of the whole sign-in flow in tgflow.mjs (what tg.mjs runs) against FakeDC:
// initConnection, PHONE_MIGRATE to another DC, code, 2FA via SRP, a saved session reused
// from a new connection, dialogs and sending to Saved Messages.
// Usage: node check_login.mjs tgproto.wasm
import fs from 'node:fs';
import { loadCore } from './tgclient.mjs';
import { login, openDc, dialogs, sendText } from './tgflow.mjs';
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
await sendText(core, s, { kind: 'self' }, 'Привет из Blood');
s.close();

console.log('server saw:', dc.log.join(' -> '));
const ok = r.dc === 4 && r.user.startsWith('user\t777000\tAda') && list.length === 1 && list[0].title === 'Grace' && list[0].last === 'Привет из Blood'
  && dc.sent.length === 1 && dc.sent[0][1] === 'Привет из Blood' && dc.log.includes('PHONE_MIGRATE') && dc.log.includes('checkPassword') && dc.apiId === 12345;
console.log(ok ? 'LOGIN FLOW OK' : 'LOGIN FLOW FAIL');
process.exit(ok ? 0 : 1);
