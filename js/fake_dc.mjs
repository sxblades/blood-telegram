// A fake Telegram data center behind a WebSocket-shaped object, for tests without network.
// Server side of obfuscated2 + intermediate framing, the auth key handshake and ping, all in Node/OpenSSL.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';

const rnd = (n) => crypto.randomBytes(n);
const sha1 = (...b) => crypto.createHash('sha1').update(Buffer.concat(b)).digest();
const sha256 = (...b) => crypto.createHash('sha256').update(Buffer.concat(b)).digest();
const xor = (a, b) => Buffer.from(a.map((v, i) => v ^ b[i]));
const toBig = (b) => BigInt('0x' + (Buffer.from(b).toString('hex') || '0'));
const fromBig = (x, len) => Buffer.from(x.toString(16).padStart(len * 2, '0'), 'hex');
function powmod(b, x, m) { let r = 1n; b %= m; while (x > 0n) { if (x & 1n) r = r * b % m; b = b * b % m; x >>= 1n; } return r; }
function ecb(key, block, dec) { const c = dec ? crypto.createDecipheriv('aes-256-ecb', key, null) : crypto.createCipheriv('aes-256-ecb', key, null); c.setAutoPadding(false); return Buffer.concat([c.update(block), c.final()]); }
function ige(data, key, iv, dec) {
  let c = iv.subarray(0, 16), p = iv.subarray(16, 32); const res = [];
  for (let o = 0; o < data.length; o += 16) { const blk = data.subarray(o, o + 16);
    if (!dec) { const y = xor(ecb(key, xor(blk, c), false), p); res.push(y); c = y; p = blk; } else { const x = xor(ecb(key, xor(blk, p), true), c); res.push(x); p = x; c = blk; } }
  return Buffer.concat(res);
}
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const i64 = (v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt.asIntN(64, BigInt(v))); return b; };
const tlBytes = (d) => { d = Buffer.from(d); const head = d.length <= 253 ? Buffer.from([d.length]) : Buffer.from([254, d.length & 255, (d.length >> 8) & 255, (d.length >> 16) & 255]); return Buffer.concat([head, d, Buffer.alloc((4 - (head.length + d.length) % 4) % 4)]); };
class R { constructor(b) { this.b = b; this.o = 0; } u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; } i64() { const v = this.b.readBigInt64LE(this.o); this.o += 8; return v; }
  raw(n) { const v = this.b.subarray(this.o, this.o + n); this.o += n; return v; }
  bytes() { let n = this.b[this.o], h = 1; if (n === 254) { n = this.b[this.o + 1] | (this.b[this.o + 2] << 8) | (this.b[this.o + 3] << 16); h = 4; } const v = this.b.subarray(this.o + h, this.o + h + n); this.o += h + n + (4 - (h + n) % 4) % 4; return v; } }
let serverMsgId = 1n;
const plain = (body) => Buffer.concat([Buffer.alloc(8), i64(((BigInt(Date.now()) << 32n) / 1000n) | 1n), u32(body.length), body]);

export class FakeDC {
  constructor() {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 });
    const jwk = privateKey.export({ format: 'jwk' });
    this.N = Buffer.from(jwk.n, 'base64url'); this.E = Buffer.from(jwk.e, 'base64url'); this.D = toBig(Buffer.from(jwk.d, 'base64url'));
    this.fp = sha1(tlBytes(this.N), tlBytes(this.E)).readBigInt64LE(12);
    this.P = crypto.getDiffieHellman('modp14').getPrime();
    this.goodPrime = Buffer.from(fs.readFileSync(new URL('../tgproto/keys.blood', import.meta.url), 'utf8').match(/GOOD_DH_PRIME: str = "([0-9a-f]+)"/)[1], 'hex');
    this.keyBlob = Buffer.concat([this.N, Buffer.from([this.E.length]), this.E]);
    this.log = []; this.keys = new Map(); this.salts = new Map(); this.authKeyDc = new Map();
    this.homeDc = 4; this.code = '12345'; this.password = 'hunter2'; this.sent = [];
    // A 600 KB "JPEG" on DC2 so the client has to sign in there and fetch it in two chunks.
    this.photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), rnd(600 * 1024)]); this.photoRef = rnd(12);
    this.exported = new Map(); this.imported = new Set(); this.fileChunks = 0;
  }
  // Answers to API requests (after unwrapping invokeWithLayer/initConnection).
  answer(body) {
    let id = body.readUInt32LE(0);
    if (id === 0xda9b0d0d) { body = body.subarray(8); id = body.readUInt32LE(0); }
    if (id === 0xc1cd5ea9) { const r = new R(body); r.u32(); const flags = r.u32(); this.apiId = r.u32(); for (let i = 0; i < 6; i++) r.bytes(); if (flags & 3) throw new Error('unexpected initConnection flags'); body = body.subarray(r.o); id = body.readUInt32LE(0); this.log.push('initConnection'); }
    const r = new R(body); r.u32();
    switch (id) {
      case 0xc4f9186b: return { result: Buffer.concat([u32(0x997275b5), Buffer.from('config')]) };
      case 0xa677244f: { // auth.sendCode
        if (this.dcId !== this.homeDc) { this.log.push('PHONE_MIGRATE'); return { error: [303, 'PHONE_MIGRATE_' + this.homeDc] }; }
        this.phone = r.bytes().toString(); this.log.push('sendCode');
        return { result: Buffer.concat([u32(0x5e002502), u32(0), u32(0x3dbb5986), u32(5), tlBytes(Buffer.from('HASH42'))]) }; }
      case 0x8d52a951: { // auth.signIn
        r.u32(); r.bytes(); const hash = r.bytes().toString(), code = r.bytes().toString(); this.log.push('signIn');
        if (hash !== 'HASH42') return { error: [400, 'PHONE_CODE_HASH_INVALID'] };
        if (code !== this.code) return { error: [400, 'PHONE_CODE_INVALID'] };
        return { error: [401, 'SESSION_PASSWORD_NEEDED'] }; }
      case 0x548a30f5: return { result: this.passwordAnswer() };
      case 0xd18b4d16: { // auth.checkPassword
        r.u32(); const srpId = r.i64(), A = r.bytes(), M1 = r.bytes(); this.log.push('checkPassword');
        if (!this.checkSrp(srpId, A, M1)) return { error: [400, 'PASSWORD_HASH_INVALID'] };
        const user = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2 | (1 << 10)), u32(0), i64(777000n), i64(31337n), tlBytes(Buffer.from('Ada'))]);
        return { result: Buffer.concat([u32(0x2ea2c0d4), u32(0), user]) }; }
      case 0xa0f4cb4f: { // messages.getDialogs
        this.log.push('getDialogs');
        const user = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2), u32(0), i64(42n), i64(99n), tlBytes(Buffer.from('Grace'))]);
        const dialog = Buffer.concat([u32(0xfc89f7f3), u32(0), u32(0x59511722), i64(42n), u32(7), u32(0), u32(0), u32(2), u32(0), u32(0), u32(0), u32(0x99622c0c), u32(0)]);
        const message = Buffer.concat([u32(0xf901a47e), u32(0), u32(0), u32(7), u32(0x59511722), i64(42n), u32(1767150000), tlBytes(Buffer.from('Привет из Blood'))]);
        return { result: Buffer.concat([u32(0x2dfdd993), u32(0), u32(0x1cb5c415), u32(1), dialog, u32(0x1cb5c415), u32(1), message, u32(0x1cb5c415), u32(0), u32(0x1cb5c415), u32(1), user]) }; }
      case 0x4423e6c5: { // messages.getHistory -> Grace's chat, or a login code from 777000
        this.log.push('getHistory');
        if (r.u32() === 0xdde8a54c && r.i64() === 777000n) {
          const svc = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2), u32(0), i64(777000n), i64(5n), tlBytes(Buffer.from('Telegram'))]);
          const m = Buffer.concat([u32(0xf901a47e), u32(1 << 8), u32(0), u32(30), u32(0x59511722), i64(777000n), u32(0x59511722), i64(777000n), u32(1767150030), tlBytes(Buffer.from('Login code: 54321. Do not give this code to anyone.'))]);
          return { result: Buffer.concat([u32(0x1d73e7ea), u32(0x1cb5c415), u32(1), m, u32(0x1cb5c415), u32(0), u32(0x1cb5c415), u32(0), u32(0x1cb5c415), u32(1), svc]) }; }
        const grace = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2), u32(0), i64(42n), i64(99n), tlBytes(Buffer.from('Grace'))]);
        const me = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2 | (1 << 10)), u32(0), i64(777000n), i64(31337n), tlBytes(Buffer.from('Ada'))]);
        const peer = Buffer.concat([u32(0x59511722), i64(42n)]);
        // from: 42 (Grace), 777000 (the signed-in user, sent with no out flag), or null for an outgoing message.
        const msg = (id, from, out, t, media = null) => Buffer.concat([u32(0xf901a47e), u32((out ? 2 : 0) | (from ? 1 << 8 : 0) | (media ? 1 << 9 : 0)), u32(0), u32(id),
          ...(from ? [u32(0x59511722), i64(from)] : []), peer, u32(1767150000 + id), tlBytes(Buffer.from(t)), ...(media ? [media] : [])]);
        const photo = Buffer.concat([u32(0xe216eb63), u32(1), u32(0xfb197a65), u32(0), i64(555n), i64(777n), tlBytes(this.photoRef), u32(1767150009),
          u32(0x1cb5c415), u32(1), u32(0x75c78e60), tlBytes(Buffer.from('x')), u32(800), u32(600), u32(this.photo.length), u32(2)]);
        const list = [msg(9, 42n, false, 'смотри', photo), msg(8, null, true, 'и тебе привет'), msg(7, 42n, false, 'Привет из Blood'), msg(6, 777000n, false, 'с другого устройства')];
        return { result: Buffer.concat([u32(0x1d73e7ea), u32(0x1cb5c415), u32(list.length), ...list, u32(0x1cb5c415), u32(0), u32(0x1cb5c415), u32(0), u32(0x1cb5c415), u32(2), grace, me]) }; }
      case 0xe5bfffcd: { // auth.exportAuthorization
        const dc = r.u32(); if (dc === this.keyDc) return { error: [400, 'DC_ID_INVALID'] };
        const id = BigInt(this.exported.size + 1), token = rnd(32); this.exported.set(id, token); this.log.push('exportAuthorization');
        return { result: Buffer.concat([u32(0xb434e2b8), i64(id), tlBytes(token)]) }; }
      case 0xa57a7dad: { // auth.importAuthorization
        const id = r.i64(), token = r.bytes();
        if (!this.exported.get(id)?.equals(token)) return { error: [400, 'AUTH_BYTES_INVALID'] };
        this.exported.delete(id); this.imported.add(this.keyHex); this.log.push('importAuthorization');
        const user = Buffer.concat([u32(0xb1b8cc83), u32(1 | 2 | (1 << 10)), u32(0), i64(777000n), i64(31337n), tlBytes(Buffer.from('Ada'))]);
        return { result: Buffer.concat([u32(0x2ea2c0d4), u32(0), user]) }; }
      case 0xbe5335be: { // upload.getFile
        r.u32(); const loc = r.u32(); const pid = r.i64(), hash = r.i64(), ref = r.bytes(), size = r.bytes().toString(), offset = Number(r.i64()), limit = r.u32();
        if (this.keyDc !== 2) return { error: [303, 'FILE_MIGRATE_2'] };
        if (!this.imported.has(this.keyHex)) return { error: [401, 'AUTH_KEY_UNREGISTERED'] };
        if (loc !== 0x40181ffe || pid !== 555n || hash !== 777n || size !== 'x') return { error: [400, 'LOCATION_INVALID'] };
        if (!Buffer.from(ref).equals(this.photoRef)) return { error: [400, 'FILE_REFERENCE_EXPIRED'] };
        if (offset % 4096 || (1 << 20) % limit) return { error: [400, 'LIMIT_INVALID'] };
        this.fileChunks++; this.log.push('getFile');
        return { result: Buffer.concat([u32(0x096a18d5), u32(0x007efe0e), u32(1767150009), tlBytes(this.photo.subarray(offset, offset + limit))]) }; }
      case 0xfef48f62: { // messages.sendMessage
        r.u32(); const peer = r.u32(); const extra = { 0x7da07ec9: 0, 0xdde8a54c: 16, 0x35a95cb9: 8, 0x27bcbbfc: 16 }[peer];
        if (extra === undefined) throw new Error('fake DC: unknown InputPeer ' + peer.toString(16));
        const peerId = extra ? r.i64() : 0n; if (extra === 16) r.i64();
        const text = r.bytes().toString(); this.sent.push([peer, text, peerId]); this.log.push('sendMessage');
        return { result: Buffer.concat([u32(0x9015e101), u32(2), u32(8), u32(1), u32(1), u32(1767150001)]) }; }
    }
    throw new Error('fake DC: unexpected request 0x' + id.toString(16));
  }
  passwordAnswer() {
    const P = this.goodPrime, p = toBig(P), g = 3n;
    this.salt1 = rnd(40); this.salt2 = rnd(16);
    const ph1 = sha256(this.salt2, sha256(this.salt1, Buffer.from(this.password), this.salt1), this.salt2);
    this.x = toBig(sha256(this.salt2, crypto.pbkdf2Sync(ph1, this.salt1, 100000, 64, 'sha512'), this.salt2));
    this.v = powmod(g, this.x, p); this.k = toBig(sha256(P, fromBig(g, 256)));
    this.b = toBig(rnd(256)) % p; this.B = (this.k * this.v + powmod(g, this.b, p)) % p; this.srpId = 0x0102030405060708n;
    const algo = Buffer.concat([u32(0x3a912d4a), tlBytes(this.salt1), tlBytes(this.salt2), u32(3), tlBytes(P)]);
    return Buffer.concat([u32(0x957b50fb), u32(1 << 2), algo, tlBytes(fromBig(this.B, 256)), i64(this.srpId), algo, u32(0x004a8537), tlBytes(rnd(8))]);
  }
  checkSrp(srpId, A, M1) {
    const P = this.goodPrime, p = toBig(P), g = 3n, gPad = fromBig(g, 256), Bb = fromBig(this.B, 256);
    if (srpId !== this.srpId) return false;
    const u = toBig(sha256(A, Bb));
    const S = powmod(toBig(A) * powmod(this.v, u, p) % p, this.b, p);
    const hp = sha256(P), hg = sha256(gPad);
    const want = sha256(Buffer.from(hp.map((c, i) => c ^ hg[i])), sha256(this.salt1), sha256(this.salt2), A, Bb, sha256(fromBig(S, 256)));
    return want.equals(Buffer.from(M1));
  }
  // Returns a WebSocket class bound to this DC.
  socketClass() {
    const dc = this;
    return class FakeSocket {
      constructor(url, proto) { this.url = url; this.proto = proto; this.c2s = null; this.s2c = null; this.buf = Buffer.alloc(0); setTimeout(() => this.onopen && this.onopen(), 0); }
      send(data) {
        data = Buffer.from(data);
        if (!this.c2s) {
          const init = data.subarray(0, 64), rev = Buffer.from(init.subarray(8, 56)).reverse();
          this.c2s = crypto.createDecipheriv('aes-256-ctr', init.subarray(8, 40), init.subarray(40, 56));
          this.s2c = crypto.createCipheriv('aes-256-ctr', rev.subarray(0, 32), rev.subarray(32, 48));
          const dec = this.c2s.update(init);
          dc.tag = dec.readUInt32LE(56); dc.dcId = dec.readInt16LE(60);
          data = data.subarray(64); if (!data.length) return;
        }
        this.buf = Buffer.concat([this.buf, this.c2s.update(data)]);
        while (this.buf.length >= 4) { const n = this.buf.readUInt32LE(0); if (this.buf.length < 4 + n) break;
          const pkt = this.buf.subarray(4, 4 + n); this.buf = this.buf.subarray(4 + n);
          dc.lastSocket = this; const reply = dc.handle(pkt); if (reply) this.reply(reply); }
      }
      reply(payload) { const framed = this.s2c.update(Buffer.concat([u32(payload.length), payload]));
        // Split the reply across two WebSocket messages to exercise reassembly.
        const cut = Math.max(1, framed.length >> 1);
        for (const part of [framed.subarray(0, cut), framed.subarray(cut)]) setTimeout(() => this.onmessage && this.onmessage({ data: part.buffer.slice(part.byteOffset, part.byteOffset + part.length) }), 0); }
      close() {}
    };
  }
  handle(pkt) {
    if (pkt.readBigUInt64LE(0) === 0n) {
      const body = pkt.subarray(20, 20 + pkt.readUInt32LE(16)); const r = new R(body); const id = r.u32();
      if (id === 0xbe7e8ef1) { this.nonce = Buffer.from(r.raw(16)); this.serverNonce = rnd(16); this.log.push('req_pq_multi');
        return plain(Buffer.concat([u32(0x05162463), this.nonce, this.serverNonce, tlBytes(Buffer.from('17ED48941A08F981', 'hex')), u32(0x1cb5c415), u32(1), i64(this.fp)])); }
      if (id === 0xd712e4be) { r.raw(32); r.bytes(); r.bytes(); r.i64(); const enc = r.bytes();
        const kae = fromBig(powmod(toBig(enc), this.D, toBig(this.N)), 256); const aesEnc = kae.subarray(32), tk = xor(kae.subarray(0, 32), sha256(aesEnc));
        const dwh = ige(aesEnc, tk, Buffer.alloc(32), true); const wp = Buffer.from(dwh.subarray(0, 192)).reverse();
        if (!sha256(tk, wp).equals(dwh.subarray(192))) throw new Error('RSA_PAD hash');
        const ri = new R(wp); ri.u32(); ri.bytes(); ri.bytes(); ri.bytes(); ri.raw(32); this.newNonce = Buffer.from(ri.raw(32)); this.innerDc = ri.u32();
        this.a = toBig(rnd(256)) % (toBig(this.P) - 2n) + 1n; const gA = fromBig(powmod(2n, this.a, toBig(this.P)), 256);
        const inner = Buffer.concat([u32(0xb5890dba), this.nonce, this.serverNonce, u32(2), tlBytes(this.P), tlBytes(gA), u32(Math.floor(Date.now() / 1000))]);
        const h1 = sha1(this.newNonce, this.serverNonce), h2 = sha1(this.serverNonce, this.newNonce), h3 = sha1(this.newNonce, this.newNonce);
        this.tk = Buffer.concat([h1, h2.subarray(0, 12)]); this.tiv = Buffer.concat([h2.subarray(12, 20), h3, this.newNonce.subarray(0, 4)]);
        let ans = Buffer.concat([sha1(inner), inner]); ans = Buffer.concat([ans, rnd((16 - ans.length % 16) % 16)]);
        this.log.push('req_DH_params');
        return plain(Buffer.concat([u32(0xd0e8075c), this.nonce, this.serverNonce, tlBytes(ige(ans, this.tk, this.tiv, false))])); }
      if (id === 0xf5045f1f) { r.raw(32); const cdh = ige(Buffer.from(r.bytes()), this.tk, this.tiv, true); const rc = new R(cdh.subarray(20)); rc.u32(); rc.raw(32); rc.i64(); const gB = rc.bytes();
        this.authKey = fromBig(powmod(toBig(gB), this.a, toBig(this.P)), 256);
        this.keys.set(sha1(this.authKey).readBigUInt64LE(12), this.authKey);
        this.authKeyDc.set(this.authKey.toString('hex'), this.dcId);
        const nh1 = sha1(this.newNonce, Buffer.from([1]), sha1(this.authKey).subarray(0, 8)).subarray(4, 20);
        this.log.push('set_client_DH_params');
        return plain(Buffer.concat([u32(0x3bcbf734), this.nonce, this.serverNonce, nh1])); }
      throw new Error('unexpected plain message ' + id.toString(16));
    }
    // encrypted client message (x = 0)
    const ak = this.keys.get(pkt.readBigUInt64LE(0));
    if (!ak) throw new Error('unknown auth key');
    const mk = pkt.subarray(8, 24);
    const A = sha256(mk, ak.subarray(0, 36)), B = sha256(ak.subarray(40, 76), mk);
    const dec = ige(pkt.subarray(24), Buffer.concat([A.subarray(0, 8), B.subarray(8, 24), A.subarray(24, 32)]), Buffer.concat([B.subarray(0, 8), A.subarray(8, 24), B.subarray(24, 32)]), true);
    if (!sha256(ak.subarray(88, 120), dec).subarray(8, 24).equals(mk)) throw new Error('client msg_key');
    const clientSalt = dec.subarray(0, 8), sessionId = dec.subarray(8, 16), outerId = dec.readBigInt64LE(16), len = dec.readUInt32LE(28);
    let body = dec.subarray(32, 32 + len), reqMsgId = outerId;
    if (body.readUInt32LE(0) === 0x73f1f8dc) { const n = body.readUInt32LE(4); let off = 8, found = null;
      for (let i = 0; i < n; i++) { const id = body.readBigInt64LE(off), l = body.readUInt32LE(off + 12), b = body.subarray(off + 16, off + 16 + l); off += 16 + l;
        if (b.readUInt32LE(0) === 0x62d6b459) this.log.push('acks'); else { found = b; reqMsgId = id; } }
      body = found; }
    const item = (b, s) => Buffer.concat([i64(((BigInt(Date.now()) << 32n) / 1000n) | (serverMsgId++ << 2n) | 1n), u32(s), u32(b.length), b]);
    if (!this.salts.has(ak)) this.salts.set(ak, rnd(8));
    const salt = this.salts.get(ak);
    let container;
    if (!clientSalt.equals(salt)) {
      this.log.push('bad_server_salt');
      container = Buffer.concat([u32(0x73f1f8dc), u32(1), item(Buffer.concat([u32(0xedab447b), i64(reqMsgId), u32(1), u32(48), salt]), 2)]);
    } else if (body.readUInt32LE(0) === 0x7abe77ec) {
      const pingId = body.readBigInt64LE(4); this.log.push('ping');
      const nsc = Buffer.concat([u32(0x9ec20908), i64(reqMsgId), i64(0x1234n), salt]);
      const pong = Buffer.concat([u32(0x347773c5), i64(reqMsgId), i64(pingId)]);
      container = Buffer.concat([u32(0x73f1f8dc), u32(2), item(nsc, 1), item(pong, 2)]);
    } else {
      this.keyHex = ak.toString('hex'); this.keyDc = this.authKeyDc.get(this.keyHex);
      const ans = this.answer(body);
      const payload = ans.error ? Buffer.concat([u32(0x2144ca19), u32(ans.error[0]), tlBytes(Buffer.from(ans.error[1]))])
        : Buffer.concat([u32(0x3072cfa1), tlBytes(zlib.gzipSync(ans.result))]);
      container = Buffer.concat([u32(0x73f1f8dc), u32(1), item(Buffer.concat([u32(0xf35c6d01), i64(reqMsgId), payload]), 3)]);
    }
    this.last = { ak, salt, sessionId: Buffer.from(sessionId) };
    return this.seal(ak, salt, sessionId, container, ((BigInt(Date.now()) << 32n) / 1000n) | 1n, 3);
  }
  // Server-initiated message (an update) to the session that spoke last, as Telegram pushes them.
  push(body) {
    const { ak, salt, sessionId } = this.last;
    this.lastSocket.reply(this.seal(ak, salt, sessionId, body, ((BigInt(Date.now()) << 32n) / 1000n) | (serverMsgId++ << 2n) | 1n, 4));
  }
  seal(ak, salt, sessionId, container, msgId, seq) {
    let plainText = Buffer.concat([salt, sessionId, i64(msgId), u32(seq), u32(container.length), container]);
    plainText = Buffer.concat([plainText, rnd(12 + (16 - (plainText.length + 12) % 16) % 16)]);
    const smk = sha256(ak.subarray(96, 128), plainText).subarray(8, 24);
    const SA = sha256(smk, ak.subarray(8, 44)), SB = sha256(ak.subarray(48, 84), smk);
    const enc = ige(plainText, Buffer.concat([SA.subarray(0, 8), SB.subarray(8, 24), SA.subarray(24, 32)]), Buffer.concat([SB.subarray(0, 8), SA.subarray(8, 24), SB.subarray(24, 32)]), false);
    return Buffer.concat([sha1(ak).subarray(12, 20), smk, enc]);
  }
}
