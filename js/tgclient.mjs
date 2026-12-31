// Thin browser/Node host for the Blood core: owns the WebSocket, the randomness and the clock.
// Everything protocol-related (obfuscation, framing, handshake, crypto, TL) runs in tgproto.wasm.
const VECTOR = 0x1cb5c415, CONTAINER = 0x73f1f8dc, PONG = 0x347773c5, NEW_SESSION = 0x9ec20908;
const getRandom = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };

export async function loadCore(wasmBytes) {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  const mem = () => new Uint8Array(e.memory.buffer);
  const allocs = [];
  const put = (b) => { const n = Math.max(b.length, 1), p = e.blood_alloc(n, 16) >>> 0; mem().set(b, p); allocs.push([p, n]); return [p, b.length]; };
  const out = (n) => { const p = e.blood_alloc(n, 16) >>> 0; allocs.push([p, n]); return [p, n]; };
  const keep = (n) => [e.blood_alloc(n, 16) >>> 0, n]; // not freed by release()
  const get = ([p], n) => mem().slice(p, p + n);
  const release = () => { for (const [p, n] of allocs.splice(0)) e.blood_free(p, n); };
  const errBuf = keep(128);
  const errText = () => new TextDecoder().decode(get(errBuf, 128)).replace(/\0.*$/s, '');
  return { e, mem, put, out, keep, get, release, errBuf, errText };
}

export async function connect({ core, WebSocket, url, dc, testDc = false, extraPrime = new Uint8Array(0), log = () => {} }) {
  const { e, put, out, keep, get, release, errBuf, errText, mem } = core;
  const ws = new WebSocket(url, 'binary');
  ws.binaryType = 'arraybuffer';
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('websocket error: ' + url)); });

  // obfuscated2 header + CTR streams (kept in WASM memory)
  const header = keep(64), enc = keep(65), dec = keep(65);
  if (e.tg_obf_init(...put(getRandom(64)), 0xeeeeeeee, dc, ...header, ...enc, ...dec) !== 0) throw new Error('obf init');
  ws.send(get(header, 64));
  release();

  let pending = [], waiters = [], stream = new Uint8Array(0);
  ws.onmessage = (ev) => {
    const chunk = new Uint8Array(ev.data);
    const c = put(chunk); e.tg_ctr(...dec, ...c);
    const plain = get(c, chunk.length); release();
    const joined = new Uint8Array(stream.length + plain.length); joined.set(stream); joined.set(plain, stream.length); stream = joined;
    for (;;) {
      const s = put(stream.subarray(0, Math.min(stream.length, 8)));
      let size = Number(e.tg_frame_size(...s)); release();
      if (size < 0) { const w = waiters.shift(); if (w) w.fail(new Error('transport error ' + size)); stream = new Uint8Array(0); return; }
      if (size === 0 || stream.length < size) break;
      const pkt = stream.slice(4, size); stream = stream.slice(size);
      const w = waiters.shift(); if (w) w.ok(pkt); else pending.push(pkt);
    }
  };
  const recv = () => pending.length ? Promise.resolve(pending.shift()) : new Promise((ok, fail) => waiters.push({ ok, fail }));
  const send = (payload) => { const o = out(payload.length + 8); const n = e.tg_frame(...enc, ...put(payload), ...o); ws.send(get(o, n)); release(); };

  let lastId = 0n;
  const msgId = () => { let id = (BigInt(Date.now()) << 32n) / 1000n & ~3n; if (id <= lastId) id = lastId + 4n; lastId = id; return id; };
  const ok = (n, what) => { if (n < 0) throw new Error(what + ': ' + errText()); return n; };

  // ---------- auth key ----------
  const t0 = performance.now();
  const nonce = getRandom(16), newNonce = getRandom(32);
  let o = out(64);
  send(get(o, e.tg_hs_req_pq(...put(nonce), msgId(), ...o))); release();
  const resPQ = await recv();
  log('resPQ received');
  const keys = out(300); const kn = e.tg_trusted_keys(testDc ? 1 : 0, ...keys); const keyBlob = get(keys, kn);
  o = out(1024); const sn = out(16);
  const n2 = ok(e.tg_hs_req_dh(...put(resPQ), ...put(nonce), ...put(newNonce), ...put(keyBlob), testDc ? 10000 + dc : dc, ...put(getRandom(192 + 32 * 8)), msgId(), ...o, ...sn, ...errBuf), 'req_DH_params');
  const serverNonce = get(sn, 16); send(get(o, n2)); release();
  const serverDH = await recv();
  log('server_DH_params received');
  o = out(1024); const ak = keep(256);
  const n3 = ok(e.tg_hs_set_dh(...put(serverDH), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(getRandom(256)), ...put(getRandom(16)), msgId(), ...put(extraPrime), ...o, ...ak, ...errBuf), 'set_client_DH_params');
  send(get(o, n3)); release();
  const gen = await recv();
  const saltB = out(8);
  ok(e.tg_hs_check(...put(gen), ...put(nonce), ...put(serverNonce), ...put(newNonce), ...put(get(ak, 256)), ...saltB, ...errBuf), 'dh_gen');
  let salt = new DataView(get(saltB, 8).buffer).getBigUint64(0, true); release();
  const authKey = get(ak, 256);
  const handshakeMs = performance.now() - t0;
  log(`auth key ready in ${handshakeMs.toFixed(0)} ms`);

  // ---------- encrypted session ----------
  const sessionId = new DataView(getRandom(8).buffer).getBigUint64(0, true);
  let seq = 0;
  const call = async (body, contentRelated = true) => {
    const s = contentRelated ? seq * 2 + 1 : seq * 2; if (contentRelated) seq++;
    const om = out(body.length + 1200);
    const n = e.tg_encrypt(...put(authKey), salt, sessionId, msgId(), s, ...put(body), ...put(getRandom(64)), ...om);
    if (n < 0) throw new Error('encrypt');
    send(get(om, n)); release();
  };
  const read = async () => {
    const pkt = await recv();
    const bo = out(pkt.length), meta = out(28);
    const n = e.tg_decrypt(...put(authKey), ...put(pkt), ...bo, ...meta, ...errBuf);
    if (n < 0) throw new Error('decrypt: ' + errText());
    const body = get(bo, n); release();
    return body;
  };
  // Flatten msg_container and find a constructor id.
  const ids = (body) => {
    const dv = new DataView(body.buffer, body.byteOffset, body.byteLength), id = dv.getUint32(0, true);
    if (id !== CONTAINER) return [[id, body]];
    const res = []; let off = 8; const count = dv.getUint32(4, true);
    for (let i = 0; i < count; i++) { const len = dv.getUint32(off + 12, true); const inner = body.subarray(off + 16, off + 16 + len); res.push(...ids(inner)); off += 16 + len; }
    return res;
  };

  const pingId = new DataView(getRandom(8).buffer).getBigInt64(0, true);
  const po = out(16); const pn = e.tg_ping_body(pingId, ...po); const pingBody = get(po, pn); release();
  const tp = performance.now();
  await call(pingBody);
  let pong = null;
  for (let i = 0; i < 4 && !pong; i++) {
    for (const [id, b] of ids(await read())) {
      if (id === NEW_SESSION) log('new_session_created');
      if (id === PONG) { const dv = new DataView(b.buffer, b.byteOffset); pong = dv.getBigInt64(12, true); }
    }
  }
  const pingMs = performance.now() - tp;
  if (pong !== pingId) throw new Error('pong ping_id mismatch');
  log(`pong in ${pingMs.toFixed(0)} ms`);
  return { ws, authKey, salt, sessionId, handshakeMs, pingMs, call, read };
}
