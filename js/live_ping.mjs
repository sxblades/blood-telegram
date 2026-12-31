// Live check against a real Telegram data center (no account, no api_id needed):
// obfuscated2 WebSocket transport, auth key handshake with Telegram's built-in RSA key, then ping.
// Usage: node js/live_ping.mjs [tgproto.wasm] [dc=2] [--test]
import fs from 'node:fs';
import { loadCore, connect } from './tgclient.mjs';

const args = process.argv.slice(2);
const wasm = args.find((a) => a.endsWith('.wasm')) ?? new URL('../tgproto.wasm', import.meta.url);
const dc = Number(args.find((a) => /^\d$/.test(a)) ?? 2);
const testDc = args.includes('--test');
const names = { 1: 'pluto', 2: 'venus', 3: 'aurora', 4: 'vesta', 5: 'flora' };
const url = `wss://${names[dc]}.web.telegram.org/${testDc ? 'apiws_test' : 'apiws'}`;
if (typeof WebSocket === 'undefined') { console.error('Needs Node 22+ (global WebSocket).'); process.exit(2); }

console.log(`connecting to ${url} (DC${dc}${testDc ? ' test' : ''})`);
const core = await loadCore(fs.readFileSync(wasm));
const s = await connect({ core, WebSocket, url, dc, testDc, log: (m) => console.log('  ' + m) });
console.log(`LIVE OK: auth key ${Buffer.from(s.authKey.slice(0, 4)).toString('hex')}…, handshake ${s.handshakeMs.toFixed(0)} ms, ping ${s.pingMs.toFixed(0)} ms`);
s.ws.close();
