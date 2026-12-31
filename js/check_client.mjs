// End-to-end offline test: the real host code (tgclient.mjs) + Blood WASM against FakeDC.
// Usage: node check_client.mjs tgproto.wasm
import fs from 'node:fs';
import { loadCore, connect } from './tgclient.mjs';
import { FakeDC } from './fake_dc.mjs';

const dc = new FakeDC();
const core = await loadCore(fs.readFileSync(process.argv[2]));
// Swap the built-in Telegram keys for the fake DC's key: same API as tg_trusted_keys.
const realTrusted = core.e.tg_trusted_keys;
core.e = Object.assign(Object.create(null), core.e, { tg_trusted_keys: (_t, p, n) => { core.mem().set(dc.keyBlob, p); return dc.keyBlob.length; } });
const s = await connect({ core, WebSocket: dc.socketClass(), url: 'wss://fake/apiws', dc: 2, extraPrime: dc.P, log: (m) => console.log('client:', m) });
const same = Buffer.from(s.authKey).equals(dc.authKey);
console.log('server saw:', dc.log.join(' -> '), '| obfuscated2 tag', dc.tag.toString(16), '| dc', dc.dcId);
console.log(same && dc.tag === 0xeeeeeeee && dc.dcId === 2 ? `CLIENT OK: handshake ${s.handshakeMs.toFixed(0)} ms, ping ${s.pingMs.toFixed(0)} ms, auth keys match` : 'FAIL');
process.exit(same ? 0 : 1);
