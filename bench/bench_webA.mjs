// Blood/WASM core vs Web A's MTProto core (GramJS in telegram-tt), same operations, same bytes.
// Usage: node --experimental-transform-types --import ./register.mjs bench_webA.mjs /path/to/telegram-tt
// Loads only Web A's pure modules (TL, BinaryReader, Factorizator, modExp); no npm install needed.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { loadCore } from '../js/tgclient.mjs';

const tt = process.argv[2] ?? '/tmp/dl/webA/tt';
const g = (p) => import(`${tt}/src/lib/gramjs/${p}`);
const Api = (await g('tl/apiHelpers.ts')).buildApiFromTlSchema();
const BinaryReader = (await g('extensions/BinaryReader.ts')).default;
const { Factorizator } = await g('crypto/Factorizator.ts');
const { modExp } = await g('Helpers.ts');

const blood = await loadCore(fs.readFileSync(new URL('../tgproto.wasm', import.meta.url)));
const b237 = await loadCore(fs.readFileSync(new URL('./bench237.wasm', import.meta.url)));

function bench(fn, minMs = 400) {
  for (let i = 0; i < 20; i++) fn();
  const times = []; const end = performance.now() + minMs;
  while (performance.now() < end || times.length < 15) { const t = performance.now(); fn(); times.push(performance.now() - t); }
  times.sort((a, b) => a - b); return times[times.length >> 1];
}
const fmt = (ms) => ms >= 1 ? `${ms.toFixed(2)} ms` : `${(ms * 1000).toFixed(1)} µs`;
const rows = [];
const row = (name, webA, bl, note = '') => { rows.push([name, webA, bl, note]); console.log(`${name.padEnd(42)} Web A ${fmt(webA).padStart(10)}   Blood ${fmt(bl).padStart(10)}   ${(webA / bl).toFixed(2)}x ${note}`); };

// ---------- 1. messages.Dialogs decode (the chat list) ----------
const WORDS = ['привет', 'hello', 'مرحبا', '你好', 'meeting', 'tomorrow', 'at', 'ten', 'the', 'build', 'is', 'green', '🎉', 'ok', 'see', 'you'];
const words = (n) => Array.from({ length: n }, (_, i) => WORDS[(i * 7 + n) % 16]).join(' ');
for (const N of [20, 100, 500]) {
  // The sample is written by the Blood side; Web A must read it back to the same values.
  const o = b237.out(4 << 20); const len = b237.e.bench_make_dialogs(N, ...o); const bytes = Buffer.from(b237.get(o, len)); b237.release();
  const ga = new BinaryReader(bytes).tgReadObject();
  const k = Math.min(7, N - 1);
  if (ga.dialogs.length !== N || ga.users.length !== N || ga.messages[k].message !== words(8 + k % 20) || ga.dialogs[k].unreadCount !== k % 7
    || ga.users[1].lastName !== 'Фамилия' || ga.users[1].username !== 'user1' || !ga.messages[3].entities) throw new Error('Web A read the sample differently');
  const p = b237.put(bytes); const cnt = b237.e.bench_decode_dialogs(...p); b237.release();
  if (cnt !== N * 3) throw new Error(`Blood read ${cnt}, want ${N * 3}`);
  const wa = bench(() => new BinaryReader(bytes).tgReadObject());
  const bl = bench(() => { const q = b237.put(bytes); b237.e.bench_decode_dialogs(...q); b237.release(); });
  row(`decode messages.Dialogs, ${N} chats (${(bytes.length / 1024).toFixed(0)} KB)`, wa, bl);
}

// ---------- 2. auth key handshake math ----------
const pq = 0x17ED48941A08F981n;
{
  const r = Factorizator.factorize(pq);
  if (BigInt(blood.e.tg_factor_pq(pq)) !== ((r.p << 32n) | r.q)) throw new Error('factor mismatch');
  row('factor pq (resPQ)', bench(() => Factorizator.factorize(pq)), bench(() => blood.e.tg_factor_pq(pq)));
}
const toBig = (b) => BigInt('0x' + Buffer.from(b).toString('hex'));
const fromBig = (x, n = 256) => Buffer.from(x.toString(16).padStart(n * 2, '0'), 'hex');
const P = Buffer.from(fs.readFileSync(new URL('../tgproto/keys.blood', import.meta.url), 'utf8').match(/GOOD_DH_PRIME: str = "([0-9a-f]+)"/)[1], 'hex');
const N_RSA = Buffer.from(fs.readFileSync(new URL('../tgproto/keys.blood', import.meta.url), 'utf8').match(/PROD_RSA_N: str = "([0-9a-f]+)"/)[1], 'hex');
function bloodPow(base, exp, mod) { const o = blood.out(mod.length); blood.e.tg_modpow(...blood.put(base), ...blood.put(exp), ...blood.put(mod), ...o); const v = blood.get(o, mod.length); blood.release(); return v; }
{
  const m = crypto.randomBytes(255);
  const want = fromBig(modExp(toBig(m), 65537n, toBig(N_RSA)));
  if (!Buffer.from(bloodPow(m, Buffer.from([1, 0, 1]), N_RSA)).equals(want)) throw new Error('rsa mismatch');
  row('RSA encrypt (2048-bit, e = 65537)', bench(() => modExp(toBig(m), 65537n, toBig(N_RSA))), bench(() => bloodPow(m, Buffer.from([1, 0, 1]), N_RSA)));
}
{
  const b = crypto.randomBytes(256);
  const want = fromBig(modExp(3n, toBig(b), toBig(P)));
  if (!Buffer.from(bloodPow(Buffer.from([3]), b, P)).equals(want)) throw new Error('dh mismatch');
  row('DH g^b mod p (2048-bit exponent)', bench(() => modExp(3n, toBig(b), toBig(P)), 1500), bench(() => bloodPow(Buffer.from([3]), b, P), 1500), '(done twice per handshake)');
}

// ---------- 3. AES-256-IGE (Web A: @cryptography/aes, needs telegram-tt's node_modules) ----------
let IGE = null;
try { IGE = (await g('crypto/IGE.ts')).IGE; new IGE(new Uint8Array(32), new Uint8Array(32)).encryptIge(new Uint8Array(16)); } catch { IGE = null; }
if (IGE) {
  for (const size of [4096, 1 << 20]) {
    const key = crypto.randomBytes(32), iv = crypto.randomBytes(32), data = crypto.randomBytes(size);
    const ref = Buffer.from(new IGE(key, iv).encryptIge(data));
    const o = blood.out(size); blood.e.tg_ige(0, ...blood.put(data), ...blood.put(key), ...blood.put(iv), ...o); const mine = Buffer.from(blood.get(o, size)); blood.release();
    if (!ref.equals(mine)) throw new Error('IGE mismatch with Web A');
    const label = size >= 1 << 20 ? '1 MiB' : `${size / 1024} KB`;
    const ms = size >= 1 << 20 ? 1500 : 400;
    const ige = (dec) => () => { const q = blood.out(size); blood.e.tg_ige(dec, ...blood.put(dec ? ref : data), ...blood.put(key), ...blood.put(iv), ...q); blood.release(); };
    row(`AES-256-IGE encrypt, ${label}`, bench(() => new IGE(key, iv).encryptIge(data), ms), bench(ige(0), ms));
    row(`AES-256-IGE decrypt, ${label}`, bench(() => new IGE(key, iv).decryptIge(ref), ms), bench(ige(1), ms));
  }
} else console.log('AES-IGE: skipped (run npm install in telegram-tt to load @cryptography/aes)');

// ---------- 4. sizes ----------
const gz = (f) => (fs.statSync(f).size / 1024).toFixed(0);
const wasmPath = new URL('../tgproto.wasm', import.meta.url);
const zlib = await import('node:zlib');
const wasmGz = (zlib.gzipSync(fs.readFileSync(wasmPath), { level: 9 }).length / 1024).toFixed(0);
const jsLen = ['tgclient.mjs', 'tgflow.mjs'].reduce((a, f) => a + fs.statSync(new URL('../js/' + f, import.meta.url)).size, 0);
console.log(`\nBlood core: tgproto.wasm ${gz(wasmPath)} KB (${wasmGz} KB gzip) + host JS ${(jsLen / 1024).toFixed(0)} KB`);
const dist = `${tt}/dist`;
if (fs.existsSync(dist)) {
  const files = fs.readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `${dist}/${f}`);
  const sz = (f) => [fs.statSync(f).size, zlib.gzipSync(fs.readFileSync(f), { level: 9 }).length];
  const tot = files.map(sz).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const worker = files.filter((f) => /\/worker-[^/]*\.js$/.test(f) && fs.readFileSync(f, 'utf8').includes('invokeWithLayer'));
  for (const w of worker) { const [s1, g1] = sz(w); console.log(`Web A MTProto worker (${w.split('/').pop()}): ${(s1 / 1024).toFixed(0)} KB (${(g1 / 1024).toFixed(0)} KB gzip)`); }
  console.log(`Web A production build, all JS: ${(tot[0] / 1024).toFixed(0)} KB (${(tot[1] / 1024).toFixed(0)} KB gzip) in ${files.length} files`);
}
fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ when: new Date().toISOString(), node: process.version, rows }, null, 1));
