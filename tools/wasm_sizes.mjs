// Lists the biggest functions of a wasm file built with names (blood build --symbols), grouped by
// a name prefix too. Usage: node tools/wasm_sizes.mjs file.wasm [top=40]
import fs from 'node:fs';

const buf = fs.readFileSync(process.argv[2]), top = Number(process.argv[3] || 40);
let o = 8;
const u = () => { let r = 0, sh = 0, b; do { b = buf[o++]; r |= (b & 127) << sh; sh += 7; } while (b & 128); return r >>> 0; };
let imports = 0, bodies = [], names = new Map();
while (o < buf.length) {
  const id = buf[o++], len = u(), end = o + len;
  if (id === 2) { // imports: count function imports, so code indexes line up with names
    const n = u();
    for (let i = 0; i < n; i++) { const a = u(); o += a; const b = u(); o += b; const kind = buf[o++]; if (kind === 0) { u(); imports++; } else if (kind === 1) { o++; const f = u(); u(); if (f & 1) u(); } else if (kind === 2) { const f = u(); u(); if (f & 1) u(); } else { o += 2; } }
  } else if (id === 10) {
    const n = u();
    for (let i = 0; i < n; i++) { const sz = u(); bodies.push(sz); o += sz; }
  } else if (id === 0) {
    const nl = u(), nm = buf.subarray(o, o + nl).toString(); o += nl;
    if (nm === 'name') {
      while (o < end) {
        const sub = buf[o++], sl = u(), se = o + sl;
        if (sub === 1) { const n = u(); for (let i = 0; i < n; i++) { const idx = u(), l = u(); names.set(idx, buf.subarray(o, o + l).toString()); o += l; } }
        o = se;
      }
    }
  }
  o = end;
}
const fns = bodies.map((sz, i) => ({ sz, name: names.get(i + imports) || `#${i + imports}` })).sort((a, b) => b.sz - a.sz);
const total = bodies.reduce((a, b) => a + b, 0);
console.log(`code ${total} bytes in ${bodies.length} functions (file ${buf.length})`);
for (const f of fns.slice(0, top)) console.log(String(f.sz).padStart(8), f.name.slice(0, 120));
const groups = new Map();
for (const f of fns) {
  const n = f.name;
  const key = /Json_for_|json/.test(n) ? 'json' : /tgproto\.tl\.(enums|types|fns)/.test(n) ? (/\.read|skip/.test(n) ? 'tl readers' : /\.write/.test(n) ? 'tl writers' : 'tl other') : n.startsWith('std.') ? 'std' : n.startsWith('tgproto.') ? 'tgproto' : 'other';
  groups.set(key, (groups.get(key) || 0) + f.sz);
}
console.log('\nby group:'); for (const [k, v] of [...groups].sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(8), k);
