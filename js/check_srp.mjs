// Checks the Blood 2FA (SRP-2048) client proof against an independent Node implementation
// and against the server-side verification. Usage: node check_srp.mjs tgproto.wasm
import fs from 'node:fs';
import crypto from 'node:crypto';
import { loadCore } from './tgclient.mjs';

const { e, put, out, get, release, errBuf, errText } = await loadCore(fs.readFileSync(process.argv[2]));
const sha = (...b) => crypto.createHash('sha256').update(Buffer.concat(b.map((x) => Buffer.from(x)))).digest();
const toBig = (b) => BigInt('0x' + (Buffer.from(b).toString('hex') || '0'));
const fromBig = (x, len = 256) => Buffer.from(x.toString(16).padStart(len * 2, '0'), 'hex');
const powmod = (b, x, m) => { let r = 1n; b %= m; while (x > 0n) { if (x & 1n) r = r * b % m; b = b * b % m; x >>= 1n; } return r; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const i64 = (v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(v); return b; };
const tlBytes = (d) => { d = Buffer.from(d); const head = d.length <= 253 ? Buffer.from([d.length]) : Buffer.from([254, d.length & 255, (d.length >> 8) & 255, (d.length >> 16) & 255]); return Buffer.concat([head, d, Buffer.alloc((4 - (head.length + d.length) % 4) % 4)]); };

// Telegram's 2048-bit prime, read from the WASM key module through the handshake's known-prime constant.
const P = Buffer.from(fs.readFileSync(new URL('../tgproto/keys.blood', import.meta.url), 'utf8').match(/GOOD_DH_PRIME: str = "([0-9a-f]+)"/)[1], 'hex');
const p = toBig(P), g = 3n;
const salt1 = crypto.randomBytes(40), salt2 = crypto.randomBytes(16), password = 'correct horse battery staple';

// Server side: verifier v from the password, B = k*v + g^b.
const ph1 = sha(salt2, sha(salt1, password, salt1), salt2);
const x = toBig(sha(salt2, crypto.pbkdf2Sync(ph1, salt1, 100000, 64, 'sha512'), salt2));
const v = powmod(g, x, p);
const gPad = fromBig(g), k = toBig(sha(P, gPad));
const b = toBig(crypto.randomBytes(256)) % p;
const B = (k * v + powmod(g, b, p)) % p;
const srpId = 0x1122334455667788n;

const algo = Buffer.concat([u32(0x3a912d4a), tlBytes(salt1), tlBytes(salt2), u32(3), tlBytes(P)]);
const accountPassword = Buffer.concat([u32(0x957b50fb), u32(1 << 2), algo, tlBytes(fromBig(B)), i64(srpId), algo, u32(0x004a8537), tlBytes(crypto.randomBytes(8))]);

const aRand = crypto.randomBytes(256);
const o = out(1024);
let t0 = performance.now();
const n = e.tg_srp_check_password(...put(accountPassword), ...put(Buffer.from(password)), ...put(aRand), ...o, ...errBuf);
const ms = performance.now() - t0;
if (n < 0) { console.log('FAIL', errText()); process.exit(1); }
const req = Buffer.from(get(o, n)); release();

// Parse auth.checkPassword(inputCheckPasswordSRP srp_id A M1)
let off = 0; const rd = () => { let l = req[off], h = 1; if (l === 254) { l = req.readUIntLE(off + 1, 3); h = 4; } const v = req.subarray(off + h, off + h + l); off += h + l + (4 - (h + l) % 4) % 4; return v; };
const ok1 = req.readUInt32LE(0) === 0xd18b4d16 && req.readUInt32LE(4) === 0xd27ff082 && req.readBigInt64LE(8) === srpId;
off = 16; const A = rd(), M1 = rd();

// Independent client computation with the same a.
const a = toBig(aRand), gA = fromBig(powmod(g, a, p));
const u = toBig(sha(gA, fromBig(B)));
let t = (B - k * v % p) % p; if (t < 0n) t += p;
const sA = powmod(t, a + u * x, p);
const M1ref = sha(Buffer.from(sha(P).map((c, i) => c ^ sha(gPad)[i])), sha(salt1), sha(salt2), gA, fromBig(B), sha(fromBig(sA)));
// Server-side check: S = (A * v^u)^b.
const sServer = powmod(toBig(A) * powmod(v, u, p) % p, b, p);
const M1server = sha(Buffer.from(sha(P).map((c, i) => c ^ sha(gPad)[i])), sha(salt1), sha(salt2), A, fromBig(B), sha(fromBig(sServer)));

const ok = ok1 && Buffer.from(A).equals(gA) && Buffer.from(M1).equals(M1ref) && Buffer.from(M1).equals(M1server);
console.log(ok ? `SRP OK: Blood M1 matches the reference and the server check (${ms.toFixed(0)} ms incl. PBKDF2 100000 rounds)` : 'SRP FAIL');
process.exit(ok ? 0 : 1);
