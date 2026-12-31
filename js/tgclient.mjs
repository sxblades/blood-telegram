// Thin browser/Node host for the Blood core: owns the WebSocket, the randomness and the clock.
// Everything protocol-related (obfuscation, framing, handshake, crypto, TL) runs in tgproto.wasm.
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

export async function connect({ core, WebSocket, url, dc, testDc = false, extraPrime = new Uint8Array(0), authKey: savedKey = null, onUpdate = null, onClose = null, pingEvery = 30000, log = () => {},
  floodMax = 60, floodWait = (sec) => new Promise((ok) => setTimeout(ok, sec * 1000 + 300)) }) {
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
  let closed = false, keepalive = null, dropped = false;
  const lost = (why) => {
    if (closed) return; closed = true; clearInterval(keepalive);
    for (const w of waiters.splice(0)) w.fail(new Error('connection lost: ' + why));
    if (onClose) onClose(why);
  };
  ws.onclose = () => lost('closed');
  ws.onerror = () => lost('error');
  const recv = () => closed ? Promise.reject(new Error('connection lost')) : pending.length ? Promise.resolve(pending.shift()) : new Promise((ok, fail) => waiters.push({ ok, fail }));
  const send = (payload) => { const o = out(payload.length + 8); const n = e.tg_frame(...enc, ...put(payload), ...o); ws.send(get(o, n)); release(); };

  let lastId = 0n;
  const msgId = () => { let id = (BigInt(Date.now()) << 32n) / 1000n & ~3n; if (id <= lastId) id = lastId + 4n; lastId = id; return id; };
  const ok = (n, what) => { if (n < 0) throw new Error(what + ': ' + errText()); return n; };

  // ---------- auth key (skipped when a saved one is given; salt 0 is fixed by bad_server_salt) ----------
  const t0 = performance.now();
  let authKey, salt = 0n;
  if (savedKey) { authKey = Uint8Array.from(savedKey); } else {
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
  salt = new DataView(get(saltB, 8).buffer).getBigUint64(0, true); release();
  authKey = get(ak, 256);
  }
  const handshakeMs = performance.now() - t0;
  log(savedKey ? 'using the saved auth key' : `auth key ready in ${handshakeMs.toFixed(0)} ms`);

  // ---------- encrypted session (state lives in Blood: tg_session_*) ----------
  const sessionId = new DataView(getRandom(8).buffer).getBigUint64(0, true);
  const h = e.tg_session_new(...put(authKey), salt, sessionId); release();
  if (!h) throw new Error('session_new');
  const waiting = new Map(); // msg_id -> {ok, fail}
  const updates = [];
  const sendPacket = (pkt) => send(pkt);
  const invoke = (body) => new Promise((ok, fail) => {
    if (closed) return fail(new Error('connection lost'));
    const o = out(body.length + 1400), mid = out(8);
    const n = e.tg_session_send(h, ...put(body), BigInt(Date.now()), ...put(getRandom(1100)), ...o, ...mid, ...errBuf);
    if (n < 0) { release(); return fail(new Error('session_send: ' + errText())); }
    const id = new DataView(get(mid, 8).buffer).getBigUint64(0, true);
    waiting.set(id, { ok, fail });
    sendPacket(get(o, n)); release();
  });
  const pump = async () => {
    for (;;) {
      let pkt; try { pkt = await recv(); } catch (err) { for (const w of waiting.values()) w.fail(err); return; }
      const o = out(pkt.length * 4 + (1 << 16));
      let n = e.tg_session_receive(h, ...put(pkt), BigInt(Date.now()), ...put(getRandom(1100)), ...o, ...errBuf);
      let ev;
      if (n <= -100) { const big = out(-100 - n); n = e.tg_session_take(h, ...big); ev = n >= 0 ? get(big, n) : null; }
      else if (n >= 0) ev = get(o, n);
      if (!ev) { log('receive error: ' + errText()); release(); continue; }
      release();
      const dv = new DataView(ev.buffer); let off = 0;
      while (off < ev.length) {
        const kind = ev[off], a = dv.getBigUint64(off + 1, true), b = dv.getBigInt64(off + 9, true), len = dv.getUint32(off + 17, true);
        const data = ev.slice(off + 21, off + 21 + len); off += 21 + len;
        if (kind === 1) { const w = waiting.get(a); waiting.delete(a); if (w) w.ok(data); }
        else if (kind === 2) { const w = waiting.get(a); waiting.delete(a); const err = new Error(new TextDecoder().decode(data)); err.code = Number(b); if (w) w.fail(err); }
        else if (kind === 3) { if (onUpdate) onUpdate(data); else updates.push(data); }
        else if (kind === 4) { const w = waiting.get(a); waiting.delete(a); if (w) w.ok(b); }
        else if (kind === 5) log('new_session_created');
        else if (kind === 6) sendPacket(data);
        else if (kind === 7) { const w = waiting.get(a); waiting.delete(a); if (w) waiting.set(BigInt.asUintN(64, b), w); log('request resent'); }
      }
    }
  };
  pump();

  const pingId = new DataView(getRandom(8).buffer).getBigInt64(0, true);
  const po = out(16); const pn = e.tg_ping_body(pingId, ...po); const pingBody = get(po, pn); release();
  const tp = performance.now();
  const pong = await invoke(pingBody);
  const pingMs = performance.now() - tp;
  if (pong !== pingId) throw new Error('pong ping_id mismatch');
  log(`pong in ${pingMs.toFixed(0)} ms`);
  // Keepalive: a ping every pingEvery ms; no pong within 15 s counts as a lost connection.
  if (pingEvery) keepalive = setInterval(() => {
    const po2 = out(16); const n2 = e.tg_ping_body(new DataView(getRandom(8).buffer).getBigInt64(0, true), ...po2); const body = get(po2, n2); release();
    const timer = setTimeout(() => { try { ws.close(); } catch {} lost('ping timeout'); }, 15000);
    invoke(body).then(() => clearTimeout(timer), () => clearTimeout(timer));
  }, pingEvery);
  // FLOOD_WAIT_X: the server asks to wait X seconds; short waits are waited out and the request is
  // sent again (up to 3 times), longer ones fail with err.wait set so the page can say how long.
  const invokeWaiting = async (body) => {
    for (let tries = 0; ; tries++) {
      try { return await invoke(body); } catch (err) {
        const m = /^FLOOD(?:_PREMIUM)?_WAIT_(\d+)$/.exec(err.message || '');
        if (!m) throw err;
        const sec = Number(m[1]); err.wait = sec;
        if (sec > floodMax || tries >= 3 || closed) throw err;
        log(`flood wait ${sec} s`); await floodWait(sec);
      }
    }
  };
  return { ws, authKey, sessionId, handshakeMs, pingMs, invoke: invokeWaiting, updates, get closed() { return closed; },
    close: () => { closed = true; clearInterval(keepalive); if (!dropped) { dropped = true; e.tg_session_drop(h); } try { ws.close(); } catch {} } };
}
