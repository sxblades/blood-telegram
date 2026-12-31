// Cross-checks the Blood WASM core against Node's OpenSSL. Usage: node check_crypto.mjs tgproto.wasm
import fs from 'node:fs';
import crypto from 'node:crypto';

const inst = await WebAssembly.instantiate(await WebAssembly.compile(fs.readFileSync(process.argv[2])), {});
const e = inst.exports;
if (e.__wasm_call_ctors) e.__wasm_call_ctors();
const mem = () => new Uint8Array(e.memory.buffer);
function put(buf) { const p = e.blood_alloc(Math.max(buf.length, 1), 16) >>> 0; mem().set(buf, p); return [p, buf.length]; }
function out(n) { return [e.blood_alloc(Math.max(n, 1), 16) >>> 0, n]; }
const get = ([p, n]) => Buffer.from(mem().slice(p, p + n));
const free = (...bs) => bs.forEach(([p, n]) => e.blood_free(p, Math.max(n, 1)));

// Reference IGE on top of OpenSSL AES-256-ECB.
function ecb(key, block, dec) {
  const c = dec ? crypto.createDecipheriv('aes-256-ecb', key, null) : crypto.createCipheriv('aes-256-ecb', key, null);
  c.setAutoPadding(false); return Buffer.concat([c.update(block), c.final()]);
}
const xor = (a, b) => Buffer.from(a.map((v, i) => v ^ b[i]));
function refIge(data, key, iv, dec) {
  let c = iv.subarray(0, 16), p = iv.subarray(16, 32); const res = [];
  for (let o = 0; o < data.length; o += 16) {
    const blk = data.subarray(o, o + 16);
    if (!dec) { const y = xor(ecb(key, xor(blk, c), false), p); res.push(y); c = y; p = blk; }
    else { const x = xor(ecb(key, xor(blk, p), true), c); res.push(x); p = x; c = blk; }
  }
  return Buffer.concat(res);
}
const sha256 = (...parts) => crypto.createHash('sha256').update(Buffer.concat(parts)).digest();
function refKdf(ak, mk, x) {
  const a = sha256(mk, ak.subarray(x, x + 36)), b = sha256(ak.subarray(40 + x, 76 + x), mk);
  return Buffer.concat([a.subarray(0, 8), b.subarray(8, 24), a.subarray(24, 32), b.subarray(0, 8), a.subarray(8, 24), b.subarray(24, 32)]);
}

let fails = 0; const check = (name, ok) => { if (!ok) { fails++; console.log('FAIL', name); } };
for (let t = 0; t < 200; t++) {
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(32), data = crypto.randomBytes(16 * (1 + (t % 64)));
  for (const mode of [0, 1]) {
    const d = put(data), k = put(key), v = put(iv), o = out(data.length);
    const r = e.tg_ige(mode, ...d, ...k, ...v, ...o);
    check(`ige mode ${mode} #${t}`, r === 0 && get(o).equals(refIge(data, key, iv, mode === 1)));
    free(d, k, v, o);
  }
  const ak = crypto.randomBytes(256), plain = crypto.randomBytes(64 + 16 * (t % 8));
  for (const x of [0, 8]) {
    const a = put(ak), pl = put(plain), mo = out(16);
    check(`msg_key x=${x}`, e.tg_msg_key(...a, ...pl, x, ...mo) === 0 &&
      get(mo).equals(sha256(ak.subarray(88 + x, 120 + x), plain).subarray(8, 24)));
    const mk = get(mo), m = put(mk), ko = out(64);
    check(`kdf x=${x}`, e.tg_kdf(...a, ...m, x, ...ko) === 0 && get(ko).equals(refKdf(ak, mk, x)));
    free(a, pl, mo, m, ko);
  }
}
// Full message encryption: decrypt it back with the reference and compare.
{
  const ak = crypto.randomBytes(256), inner = crypto.randomBytes(100), pad = crypto.randomBytes(64);
  const a = put(ak), i = put(inner), p = put(pad), o = out(1024);
  const n = e.tg_encrypt_message(...a, ...i, ...p, ...o);
  const msg = get([o[0], n]);
  const keyId = crypto.createHash('sha1').update(ak).digest().subarray(12, 20);
  const mk = msg.subarray(8, 24), kv = refKdf(ak, mk, 0);
  const plain = refIge(msg.subarray(24), kv.subarray(0, 32), kv.subarray(32, 64), true);
  check('encrypt_message key id', msg.subarray(0, 8).equals(keyId));
  check('encrypt_message body', plain.subarray(0, 100).equals(inner));
  check('encrypt_message msg_key', sha256(ak.subarray(88, 120), plain).subarray(8, 24).equals(mk));
}
// Throughput of IGE in WASM vs OpenSSL-based reference (1 MiB).
{
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(32), data = crypto.randomBytes(1 << 20);
  const d = put(data), k = put(key), v = put(iv), o = out(data.length);
  let t0 = performance.now(); for (let i = 0; i < 5; i++) e.tg_ige(0, ...d, ...k, ...v, ...o); const wasm = (performance.now() - t0) / 5;
  console.log(`IGE encrypt 1 MiB in Blood/WASM: ${wasm.toFixed(1)} ms (${(1000 / wasm).toFixed(1)} MiB/s)`);
}
console.log(fails === 0 ? 'ALL OK: 400 IGE, 400 msg_key, 400 KDF, full message, all against OpenSSL' : `${fails} FAILURES`);
process.exit(fails ? 1 : 0);
