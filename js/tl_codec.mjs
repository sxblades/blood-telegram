// A small schema-driven TL encoder/decoder in plain JS, used only by the fake data center in tests.
// It is written independently of the Blood code generator, so the tests compare two implementations.
// Objects look like { _: 'message', id: 3, out: true, peer_id: { _: 'peerUser', user_id: 42n }, ... }.
import fs from 'node:fs';

const PRIM = new Set(['int', 'long', 'double', 'string', 'bytes', 'int128', 'int256', 'Bool', 'true', '#']);

export function loadSchema(...files) {
  const byName = new Map(), byId = new Map();
  for (const f of files) {
    let fn = false;
    for (let line of fs.readFileSync(f, 'utf8').split('\n')) {
      line = line.trim();
      if (line === '---functions---') { fn = true; continue; }
      if (line === '---types---') { fn = false; continue; }
      const m = /^([\w.]+)#([0-9a-f]+)\s*(.*?)\s*=\s*([^;]+);/.exec(line);
      if (!m) continue;
      const params = [];
      for (const p of m[3].split(/\s+/).filter(Boolean)) {
        if (p.startsWith('{')) continue;
        const [name, type] = p.split(':');
        const cond = /^(\w+)\.(\d+)\?(.+)$/.exec(type);
        params.push(cond ? { name, flagField: cond[1], bit: Number(cond[2]), type: cond[3] } : { name, type });
      }
      const def = { name: m[1], id: parseInt(m[2], 16) >>> 0, params, result: m[4], fn };
      byName.set(m[1], def); byId.set(def.id, def);
    }
  }
  return { byName, byId };
}

const bare = (t) => /^[a-z]/.test(t.split('.').pop()) && !PRIM.has(t);

export function encoder(schema) {
  function bytes(out, b) {
    b = Buffer.from(b);
    const head = b.length <= 253 ? Buffer.from([b.length]) : Buffer.from([254, b.length & 255, (b.length >> 8) & 255, (b.length >> 16) & 255]);
    out.push(head, b, Buffer.alloc((4 - (head.length + b.length) % 4) % 4));
  }
  function value(out, type, v) {
    const vec = /^([Vv])ector<(.+)>$/.exec(type);
    if (vec) {
      if (vec[1] === 'V') out.push(u32(0x1cb5c415));
      out.push(u32(v.length)); for (const x of v) value(out, vec[2], x); return;
    }
    switch (type) {
      case 'int': out.push(u32(v)); return;
      case 'long': { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt.asIntN(64, BigInt(v))); out.push(b); return; }
      case 'double': { const b = Buffer.alloc(8); b.writeDoubleLE(v); out.push(b); return; }
      case 'string': bytes(out, Buffer.from(String(v))); return;
      case 'bytes': bytes(out, v); return;
      case 'int128': case 'int256': out.push(Buffer.from(v)); return;
      case 'Bool': out.push(u32(v ? 0x997275b5 : 0xbc799737)); return;
      case 'true': return;
    }
    if (type.startsWith('!') || !bare(type)) { object(out, v, true); return; }
    object(out, v, false);
  }
  function object(out, v, boxed) {
    if (v && v._raw) { out.push(Buffer.from(v._raw)); return; }
    const def = schema.byName.get(v._);
    if (!def) throw new Error('tl_codec: unknown constructor ' + v._);
    if (boxed) out.push(u32(def.id));
    const flags = {};
    for (const p of def.params) if (p.flagField) {
      const set = p.type === 'true' ? !!v[p.name] : v[p.name] !== undefined && v[p.name] !== null;
      if (set) flags[p.flagField] = (flags[p.flagField] || 0) | (1 << p.bit);
    }
    for (const p of def.params) {
      if (p.type === '#') { out.push(u32(flags[p.name] || 0)); continue; }
      if (p.flagField && !((flags[p.flagField] || 0) & (1 << p.bit))) continue;
      if (v[p.name] === undefined) throw new Error(`tl_codec: ${v._}.${p.name} missing`);
      value(out, p.type, v[p.name]);
    }
  }
  return (v) => { const out = []; object(out, v, true); return Buffer.concat(out); };
}

const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };

export function decoder(schema) {
  return (buf) => {
    buf = Buffer.from(buf); let o = 0;
    const rd = {
      int: () => { const v = buf.readInt32LE(o); o += 4; return v; },
      long: () => { const v = buf.readBigInt64LE(o); o += 8; return v; },
      double: () => { const v = buf.readDoubleLE(o); o += 8; return v; },
      bytes: () => { let n = buf[o], h = 1; if (n === 254) { n = buf[o + 1] | (buf[o + 2] << 8) | (buf[o + 3] << 16); h = 4; } const v = buf.subarray(o + h, o + h + n); o += h + n + (4 - (h + n) % 4) % 4; return Buffer.from(v); },
    };
    function value(type) {
      const vec = /^([Vv])ector<(.+)>$/.exec(type);
      if (vec) { if (vec[1] === 'V') o += 4; const n = rd.int(); const a = []; for (let i = 0; i < n; i++) a.push(value(vec[2])); return a; }
      switch (type) {
        case 'int': case '#': return rd.int() >>> 0;
        case 'long': return rd.long();
        case 'double': return rd.double();
        case 'string': return rd.bytes().toString();
        case 'bytes': return rd.bytes();
        case 'int128': o += 16; return buf.subarray(o - 16, o);
        case 'int256': o += 32; return buf.subarray(o - 32, o);
        case 'Bool': return rd.int() >>> 0 === 0x997275b5;
        case 'true': return true;
      }
      return object(type.startsWith('!') || !bare(type) ? null : type);
    }
    function object(bareName) {
      const def = bareName ? schema.byName.get(bareName) : schema.byId.get(buf.readUInt32LE(o));
      if (!def) throw new Error('tl_codec: unknown id 0x' + buf.readUInt32LE(o).toString(16) + ' at ' + o);
      if (!bareName) o += 4;
      if (def.id === 0x3072cfa1) throw new Error('gzip_packed not expected');
      const v = { _: def.name }, flags = {};
      for (const p of def.params) {
        if (p.type === '#') { flags[p.name] = v[p.name] = rd.int() >>> 0; continue; }
        if (p.flagField) { if (!(flags[p.flagField] & (1 << p.bit))) { if (p.type === 'true') v[p.name] = false; continue; } }
        v[p.name] = value(p.type);
      }
      return v;
    }
    return object(null);
  };
}
