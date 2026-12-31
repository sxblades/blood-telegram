// A fake Telegram data center in Node (server side of https://core.telegram.org/mtproto/auth_key),
// built on OpenSSL and BigInt. Drives the Blood/WASM client through the whole auth key handshake,
// then checks that both sides got the same auth key and that an encrypted client message decrypts.
// Usage: node mock_dc.mjs tgproto.wasm
import fs from 'node:fs';
import crypto from 'node:crypto';

const inst = await WebAssembly.instantiate(await WebAssembly.compile(fs.readFileSync(process.argv[2])), {});
const e = inst.exports;
if (e.__wasm_call_ctors) e.__wasm_call_ctors();
const mem = () => new Uint8Array(e.memory.buffer);
const put = (b) => { const p = e.blood_alloc(Math.max(b.length, 1), 16) >>> 0; mem().set(b, p); return [p, b.length]; };
const out = (n) => [e.blood_alloc(n, 16) >>> 0, n];
const get = ([p], n) => Buffer.from(mem().slice(p, p + n));
const errBuf = out(128);
const errText = () => get(errBuf, 128).toString('utf8').replace(/\0.*$/s, '');

// ---------- helpers ----------
const rnd = (n) => crypto.randomBytes(n);
const sha1 = (...b) => crypto.createHash('sha1').update(Buffer.concat(b)).digest();
const sha256 = (...b) => crypto.createHash('sha256').update(Buffer.concat(b)).digest();
const xor = (a, b) => Buffer.from(a.map((v, i) => v ^ b[i]));
const toBig = (b) => BigInt('0x' + (Buffer.from(b).toString('hex') || '0'));
const fromBig = (x, len) => Buffer.from(x.toString(16).padStart(len * 2, '0'), 'hex');
function powmod(b, x, m) { let r = 1n; b %= m; while (x > 0n) { if (x & 1n) r = r * b % m; b = b * b % m; x >>= 1n; } return r; }
function ecb(key, block, dec) {
  const c = dec ? crypto.createDecipheriv('aes-256-ecb', key, null) : crypto.createCipheriv('aes-256-ecb', key, null);
  c.setAutoPadding(false); return Buffer.concat([c.update(block), c.final()]);
}
function ige(data, key, iv, dec) {
  let c = iv.subarray(0, 16), p = iv.subarray(16, 32); const res = [];
  for (let o = 0; o < data.length; o += 16) {
    const blk = data.subarray(o, o + 16);
    if (!dec) { const y = xor(ecb(key, xor(blk, c), false), p); res.push(y); c = y; p = blk; }
    else { const x = xor(ecb(key, xor(blk, p), true), c); res.push(x); p = x; c = blk; }
  }
  return Buffer.concat(res);
}
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const i64 = (v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return b; };
function tlBytes(d) {
  d = Buffer.from(d); const head = d.length <= 253 ? Buffer.from([d.length]) : Buffer.from([254, d.length & 255, (d.length >> 8) & 255, (d.length >> 16) & 255]);
  const pad = (4 - (head.length + d.length) % 4) % 4; return Buffer.concat([head, d, Buffer.alloc(pad)]);
}
class R { constructor(b) { this.b = b; this.o = 0; }
  u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  i64() { const v = this.b.readBigInt64LE(this.o); this.o += 8; return v; }
  raw(n) { const v = this.b.subarray(this.o, this.o + n); this.o += n; return v; }
  bytes() { let n = this.b[this.o], h = 1; if (n === 254) { n = this.b[this.o + 1] | (this.b[this.o + 2] << 8) | (this.b[this.o + 3] << 16); h = 4; }
    const v = this.b.subarray(this.o + h, this.o + h + n); this.o += h + n + (4 - (h + n) % 4) % 4; return v; } }
const plain = (body) => Buffer.concat([Buffer.alloc(8), i64(BigInt(Date.now()) * 4294967n / 1000n * 1000n | 1n), u32(body.length), body]);
const unwrap = (msg) => msg.subarray(20, 20 + msg.readUInt32LE(16));
const msgId = () => (BigInt(Date.now()) << 32n) / 1000n & ~3n;

// ---------- server keys ----------
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 });
const jwk = privateKey.export({ format: 'jwk' });
const b64 = (s) => Buffer.from(s, 'base64url');
const N = b64(jwk.n), E = b64(jwk.e), D = toBig(b64(jwk.d));
const fpJs = sha1(Buffer.concat([tlBytes(N), tlBytes(E)])).readBigInt64LE(12);
const fpBlood = e.tg_rsa_fingerprint(...put(N), ...put(E));
const dh = crypto.getDiffieHellman('modp14'); // RFC 3526 2048-bit safe prime, g = 2
const P = dh.getPrime(), G = 2;

let fails = 0; const check = (name, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!ok) fails++; };
check('rsa fingerprint Blood == OpenSSL-side', fpJs === fpBlood, fpJs.toString(16));

// ---------- 1. client: req_pq_multi ----------
const nonce = rnd(16), newNonce = rnd(32);
const o1 = out(64);
const n1 = e.tg_hs_req_pq(...put(nonce), msgId(), ...o1);
const m1 = unwrap(get(o1, n1));
check('req_pq_multi', m1.readUInt32LE(0) === 0xbe7e8ef1 && m1.subarray(4, 20).equals(nonce));

// server: resPQ
const serverNonce = rnd(16);
const pq = Buffer.from('17ED48941A08F981', 'hex');
const resPQ = Buffer.concat([u32(0x05162463), nonce, serverNonce, tlBytes(pq), u32(0x1cb5c415), u32(2), i64(123456789n), i64(fpJs)]);

// ---------- 2. client: req_DH_params ----------
const keys = Buffer.concat([N, Buffer.from([E.length]), E]);
const o2 = out(1024), sn = out(16);
let t0 = performance.now();
const n2 = e.tg_hs_req_dh(...put(plain(resPQ)), ...put(nonce), ...put(newNonce), ...put(keys), 2, ...put(rnd(192 + 32 * 8)), msgId(), ...o2, ...sn, ...errBuf);
const tReqDh = performance.now() - t0;
check('req_DH_params built', n2 > 0, n2 > 0 ? `${tReqDh.toFixed(1)} ms (factor pq + RSA in WASM)` : errText());
check('server_nonce echoed', get(sn, 16).equals(serverNonce));
const r2 = new R(unwrap(get(o2, n2)));
check('req_DH_params id', r2.u32() === 0xd712e4be);
check('nonces', r2.raw(16).equals(nonce) && r2.raw(16).equals(serverNonce));
const p = r2.bytes(), q = r2.bytes();
check('p, q', toBig(p) === 0x494C553Bn && toBig(q) === 0x53911073n);
check('fingerprint', r2.i64() === fpJs);
const enc = r2.bytes();
// server: undo RSA_PAD with the private key
const kae = fromBig(powmod(toBig(enc), D, toBig(N)), 256);
const aesEnc = kae.subarray(32), tempKey = xor(kae.subarray(0, 32), sha256(aesEnc));
const dataWithHash = ige(aesEnc, tempKey, Buffer.alloc(32), true);
const withPadding = Buffer.from(dataWithHash.subarray(0, 192)).reverse();
check('RSA_PAD hash', sha256(tempKey, withPadding).equals(dataWithHash.subarray(192)));
const ri = new R(withPadding);
check('p_q_inner_data_dc id', ri.u32() === 0xa9f55f95);
ri.bytes(); ri.bytes(); ri.bytes();
check('inner nonces', ri.raw(16).equals(nonce) && ri.raw(16).equals(serverNonce));
check('inner new_nonce', ri.raw(32).equals(newNonce));
check('inner dc', ri.u32() === 2);

// server: server_DH_params_ok
const a = toBig(rnd(256)) % (toBig(P) - 2n) + 1n;
const gA = fromBig(powmod(BigInt(G), a, toBig(P)), 256);
const inner = Buffer.concat([u32(0xb5890dba), nonce, serverNonce, u32(G), tlBytes(P), tlBytes(gA), u32(Math.floor(Date.now() / 1000))]);
const tmp = (() => {
  const h1 = sha1(newNonce, serverNonce), h2 = sha1(serverNonce, newNonce), h3 = sha1(newNonce, newNonce);
  return { key: Buffer.concat([h1, h2.subarray(0, 12)]), iv: Buffer.concat([h2.subarray(12, 20), h3, newNonce.subarray(0, 4)]) };
})();
let answer = Buffer.concat([sha1(inner), inner]);
answer = Buffer.concat([answer, rnd((16 - answer.length % 16) % 16)]);
const serverDH = Buffer.concat([u32(0xd0e8075c), nonce, serverNonce, tlBytes(ige(answer, tmp.key, tmp.iv, false))]);

// ---------- 3. client: set_client_DH_params ----------
const o3 = out(1024), ak = out(256);
t0 = performance.now();
const n3 = e.tg_hs_set_dh(...put(plain(serverDH)), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(rnd(256)), ...put(rnd(16)), msgId(), ...put(P), ...o3, ...ak, ...errBuf);
const tSetDh = performance.now() - t0;
check('set_client_DH_params built', n3 > 0, n3 > 0 ? `${tSetDh.toFixed(1)} ms (two 2048-bit modpow in WASM)` : errText());
const r3 = new R(unwrap(get(o3, n3)));
check('set_client_DH_params id', r3.u32() === 0xf5045f1f);
r3.raw(32);
const cdh = ige(Buffer.from(r3.bytes()), tmp.key, tmp.iv, true);
const rc = new R(cdh.subarray(20));
check('client_DH_inner_data id', rc.u32() === 0x6643b654);
rc.raw(32); rc.i64();
const gB = rc.bytes();
check('client_DH_inner_data hash', sha1(cdh.subarray(20, 20 + rc.o)).equals(cdh.subarray(0, 20)));
const serverAuthKey = fromBig(powmod(toBig(gB), a, toBig(P)), 256);
const clientAuthKey = get(ak, 256);
check('auth_key equal on both sides', serverAuthKey.equals(clientAuthKey), sha1(serverAuthKey).subarray(12, 20).toString('hex'));

// server: dh_gen_ok
const nh1 = sha1(newNonce, Buffer.from([1]), sha1(serverAuthKey).subarray(0, 8)).subarray(4, 20);
const genOk = Buffer.concat([u32(0x3bcbf734), nonce, serverNonce, nh1]);

// ---------- 4. client: check dh_gen_ok ----------
const salt = out(8);
const r4 = e.tg_hs_check(...put(plain(genOk)), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(clientAuthKey), ...salt, ...errBuf);
check('dh_gen_ok accepted', r4 === 0, r4 === 0 ? '' : errText());
check('server salt', get(salt, 8).equals(xor(newNonce.subarray(0, 8), serverNonce.subarray(0, 8))));

// A server with an unknown DH prime must be refused when no test prime is given.
check('unknown dh_prime refused', e.tg_hs_set_dh(...put(plain(serverDH)), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(rnd(256)), ...put(rnd(16)), msgId(), ...put(Buffer.alloc(0)), ...out(1024), ...out(256), ...errBuf) < 0, errText());
// The built-in production key must have Telegram's well-known fingerprint.
const kb = out(300); const kn = e.tg_trusted_keys(0, ...kb); const pk = get(kb, kn);
check('built-in production key fingerprint', BigInt.asUintN(64, e.tg_rsa_fingerprint(...put(pk.subarray(0, 256)), ...put(pk.subarray(257)))) === 0xd09d1d85de64fd85n);
// Wrong new_nonce_hash1 must be refused.
const bad = Buffer.from(genOk); bad[bad.length - 1] ^= 1;
check('tampered dh_gen_ok refused', e.tg_hs_check(...put(plain(bad)), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(clientAuthKey), ...salt, ...errBuf) < 0, errText());

// ---------- 5. first encrypted message, decrypted by the server ----------
const body = Buffer.concat([i64(get(salt, 8).readBigInt64LE(0)), rnd(8), i64(msgId()), u32(1), u32(4), u32(0xc4f9186b)]); // help.getConfig
const om = out(1024);
const nm = e.tg_encrypt_message(...put(clientAuthKey), ...put(body), ...put(rnd(64)), ...om);
const em = get(om, nm);
const mk = em.subarray(8, 24);
const A = sha256(mk, serverAuthKey.subarray(0, 36)), B = sha256(serverAuthKey.subarray(40, 76), mk);
const key = Buffer.concat([A.subarray(0, 8), B.subarray(8, 24), A.subarray(24, 32)]);
const iv = Buffer.concat([B.subarray(0, 8), A.subarray(8, 24), B.subarray(24, 32)]);
const dec = ige(em.subarray(24), key, iv, true);
check('server decrypts the client message', dec.subarray(0, body.length).equals(body) && sha256(serverAuthKey.subarray(88, 120), dec).subarray(8, 24).equals(mk));

console.log(fails === 0 ? '\nHANDSHAKE OK: Blood/WASM client and the Node mock DC agree on the auth key' : `\n${fails} FAILURES`);
process.exit(fails ? 1 : 0);
