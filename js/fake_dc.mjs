// A fake Telegram data center behind a WebSocket-shaped object, for tests without network.
// Server side of obfuscated2 + intermediate framing, the auth key handshake and ping, all in Node/OpenSSL.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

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
    this.keyBlob = Buffer.concat([this.N, Buffer.from([this.E.length]), this.E]);
    this.log = [];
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
          const reply = dc.handle(pkt); if (reply) this.reply(reply); }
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
        const nh1 = sha1(this.newNonce, Buffer.from([1]), sha1(this.authKey).subarray(0, 8)).subarray(4, 20);
        this.salt = xor(this.newNonce.subarray(0, 8), this.serverNonce.subarray(0, 8)); this.log.push('set_client_DH_params');
        return plain(Buffer.concat([u32(0x3bcbf734), this.nonce, this.serverNonce, nh1])); }
      throw new Error('unexpected plain message ' + id.toString(16));
    }
    // encrypted client message (x = 0)
    const ak = this.authKey, mk = pkt.subarray(8, 24);
    const A = sha256(mk, ak.subarray(0, 36)), B = sha256(ak.subarray(40, 76), mk);
    const dec = ige(pkt.subarray(24), Buffer.concat([A.subarray(0, 8), B.subarray(8, 24), A.subarray(24, 32)]), Buffer.concat([B.subarray(0, 8), A.subarray(8, 24), B.subarray(24, 32)]), true);
    if (!sha256(ak.subarray(88, 120), dec).subarray(8, 24).equals(mk)) throw new Error('client msg_key');
    const clientSalt = dec.subarray(0, 8), sessionId = dec.subarray(8, 16), outerId = dec.readBigInt64LE(16), len = dec.readUInt32LE(28);
    let body = dec.subarray(32, 32 + len), reqMsgId = outerId;
    // Unwrap a client container (acks + request).
    if (body.readUInt32LE(0) === 0x73f1f8dc) { const n = body.readUInt32LE(4); let off = 8, found = null;
      for (let i = 0; i < n; i++) { const id = body.readBigInt64LE(off), l = body.readUInt32LE(off + 12), b = body.subarray(off + 16, off + 16 + l); off += 16 + l;
        if (b.readUInt32LE(0) === 0x62d6b459) this.log.push('acks'); else { found = b; reqMsgId = id; } }
      body = found; }
    const item = (b, s) => Buffer.concat([i64(((BigInt(Date.now()) << 32n) / 1000n) | (serverMsgId++ << 2n) | 1n), u32(s), u32(b.length), b]);
    let container;
    if (!this.saltFixed) {
      // First encrypted message: tell the client its salt is wrong.
      this.saltFixed = true; const newSalt = rnd(8); this.badSalt = Buffer.from(clientSalt); this.salt = newSalt; this.log.push('bad_server_salt');
      container = Buffer.concat([u32(0x73f1f8dc), u32(1), item(Buffer.concat([u32(0xedab447b), i64(reqMsgId), u32(1), u32(48), newSalt]), 2)]);
    } else if (!clientSalt.equals(this.salt)) { throw new Error('client kept the old salt');
    } else if (body.readUInt32LE(0) === 0x7abe77ec) {
      const pingId = body.readBigInt64LE(4); this.log.push('ping');
      const nsc = Buffer.concat([u32(0x9ec20908), i64(reqMsgId), i64(0x1234n), this.salt]);
      const pong = Buffer.concat([u32(0x347773c5), i64(reqMsgId), i64(pingId)]);
      container = Buffer.concat([u32(0x73f1f8dc), u32(2), item(nsc, 1), item(pong, 2)]);
    } else {
      // Any other request: rpc_result with a gzip_packed answer echoing the request.
      this.log.push('rpc 0x' + body.readUInt32LE(0).toString(16));
      const answer = Buffer.concat([u32(0x997275b5), Buffer.from(body)]);
      const gz = Buffer.concat([u32(0x3072cfa1), tlBytes(zlib.gzipSync(answer))]);
      container = Buffer.concat([u32(0x73f1f8dc), u32(1), item(Buffer.concat([u32(0xf35c6d01), i64(reqMsgId), gz]), 3)]);
    }
    let plainText = Buffer.concat([this.salt, sessionId, i64(((BigInt(Date.now()) << 32n) / 1000n) | 1n), u32(3), u32(container.length), container]);
    plainText = Buffer.concat([plainText, rnd(12 + (16 - (plainText.length + 12) % 16) % 16)]);
    const smk = sha256(ak.subarray(96, 128), plainText).subarray(8, 24);
    const SA = sha256(smk, ak.subarray(8, 44)), SB = sha256(ak.subarray(48, 84), smk);
    const enc = ige(plainText, Buffer.concat([SA.subarray(0, 8), SB.subarray(8, 24), SA.subarray(24, 32)]), Buffer.concat([SB.subarray(0, 8), SA.subarray(8, 24), SB.subarray(24, 32)]), false);
    return Buffer.concat([sha1(ak).subarray(12, 20), smk, enc]);
  }
}
