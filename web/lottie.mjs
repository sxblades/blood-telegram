// A small Lottie player for Telegram's animated stickers (.tgs = gzipped Lottie JSON).
// It draws on a 2D canvas context and covers what stickers use: shape, null and precomp layers,
// parenting, animated transforms, paths, ellipses, rectangles, fills, strokes, gradients.
// Also masks (add, subtract, intersect), trim paths and track mattes (luma mattes are treated as alpha).
// Not covered: repeaters, text and image layers (skipped).

/// Unpacks a .tgs file into the animation JSON.
export async function loadTgs(bytes) {
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const anim = JSON.parse(text);
  if (!anim || !Array.isArray(anim.layers)) throw new Error('not a Lottie animation');
  return anim;
}

// ---------- values over time ----------

function bezierEase(x1, y1, x2, y2, x) {
  // Solve the x of the cubic bezier for t by bisection, then return its y.
  if (x <= 0) return 0; if (x >= 1) return 1;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 30; i++) {
    const cx = 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    if (Math.abs(cx - x) < 1e-5) break;
    if (cx < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
}
const first = (v, d) => Array.isArray(v) ? (v.length ? v[0] : d) : (v ?? d);
const at = (v, i, d) => Array.isArray(v) ? (v[i] ?? v[0] ?? d) : (v ?? d);

function lerp(a, b, p) {
  if (typeof a === 'number') return a + (b - a) * p;
  if (Array.isArray(a)) return a.map((x, i) => lerp(x, b?.[i] ?? x, p));
  if (a && typeof a === 'object' && a.v) {
    return { c: a.c, v: lerp(a.v, b?.v ?? a.v, p), i: lerp(a.i, b?.i ?? a.i, p), o: lerp(a.o, b?.o ?? a.o, p) };
  }
  return a;
}

/// The value of an animatable property at frame f.
export function value(prop, f) {
  if (prop == null) return undefined;
  if (prop.s === true && prop.x) return [value(prop.x, f), value(prop.y, f)]; // split position
  const k = prop.k;
  if (!prop.a || !Array.isArray(k) || !k.length || typeof k[0] !== 'object' || k[0].t === undefined) return k;
  if (f <= k[0].t) return k[0].s ?? k[0].e;
  for (let n = 0; n < k.length - 1; n++) {
    const a = k[n], b = k[n + 1];
    if (f < b.t) {
      const start = a.s, end = a.e ?? b.s;
      if (a.h || end === undefined) return start;
      const p = (f - a.t) / (b.t - a.t);
      if (Array.isArray(start) && start.length && typeof start[0] === 'number' && Array.isArray(a.o?.x) && a.o.x.length > 1) {
        return start.map((s0, i) => lerp(s0, end[i], bezierEase(at(a.o.x, i, 0), at(a.o.y, i, 0), at(a.i.x, i, 1), at(a.i.y, i, 1), p)));
      }
      const e = a.o && a.i ? bezierEase(first(a.o.x, 0), first(a.o.y, 0), first(a.i.x, 1), first(a.i.y, 1), p) : p;
      return lerp(start, end, e);
    }
  }
  const last = k[k.length - 1];
  return last.s ?? k[k.length - 2]?.e;
}
const num = (prop, f, d) => { const v = value(prop, f); return v === undefined ? d : Array.isArray(v) ? v[0] : v; };
const vec = (prop, f, d) => { const v = value(prop, f); return v === undefined ? d : Array.isArray(v) ? v : [v, v]; };

// ---------- 2D matrices [a, b, c, d, e, f] ----------

const IDENT = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/// Lottie transform (anchor, position, scale, rotation, skew) as a matrix, and its opacity 0..1.
export function transform(tr, f) {
  if (!tr) return { m: IDENT, o: 1 };
  const a = vec(tr.a, f, [0, 0]), p = vec(tr.p, f, [0, 0]), s = vec(tr.s, f, [100, 100]);
  const r = num(tr.r ?? tr.rz, f, 0) * Math.PI / 180;
  const sk = num(tr.sk, f, 0) * Math.PI / 180, sa = num(tr.sa, f, 0) * Math.PI / 180;
  let m = [1, 0, 0, 1, p[0], p[1]];
  m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
  if (sk) {
    m = mul(m, [Math.cos(sa), Math.sin(sa), -Math.sin(sa), Math.cos(sa), 0, 0]);
    m = mul(m, [1, 0, -Math.tan(sk), 1, 0, 0]);
    m = mul(m, [Math.cos(-sa), Math.sin(-sa), -Math.sin(-sa), Math.cos(-sa), 0, 0]);
  }
  m = mul(m, [s[0] / 100, 0, 0, (s[1] ?? s[0]) / 100, 0, 0]);
  m = mul(m, [1, 0, 0, 1, -a[0], -a[1]]);
  return { m, o: num(tr.o, f, 100) / 100 };
}

// ---------- drawing ----------

function tracePath(ctx, p) {
  if (!p?.v?.length) return;
  const { v, i, o } = p;
  ctx.moveTo(v[0][0], v[0][1]);
  for (let n = 1; n < v.length; n++) ctx.bezierCurveTo(v[n - 1][0] + o[n - 1][0], v[n - 1][1] + o[n - 1][1], v[n][0] + i[n][0], v[n][1] + i[n][1], v[n][0], v[n][1]);
  if (p.c) { const l = v.length - 1; ctx.bezierCurveTo(v[l][0] + o[l][0], v[l][1] + o[l][1], v[0][0] + i[0][0], v[0][1] + i[0][1], v[0][0], v[0][1]); ctx.closePath(); }
}
const K = 0.5522847498;

// Shapes as contours of cubic segments [x0, y0, c1x, c1y, c2x, c2y, x1, y1], for trim paths and masks.
function contours(sh, f) {
  if (sh.ty === 'sh' || sh.pt) {
    const p = value(sh.ks ?? sh.pt, f); if (!p?.v?.length) return [];
    const { v, i, o } = p, segs = [];
    for (let n = 1; n < v.length; n++) segs.push([v[n - 1][0], v[n - 1][1], v[n - 1][0] + o[n - 1][0], v[n - 1][1] + o[n - 1][1], v[n][0] + i[n][0], v[n][1] + i[n][1], v[n][0], v[n][1]]);
    if (p.c && v.length > 1) { const l = v.length - 1; segs.push([v[l][0], v[l][1], v[l][0] + o[l][0], v[l][1] + o[l][1], v[0][0] + i[0][0], v[0][1] + i[0][1], v[0][0], v[0][1]]); }
    return [segs];
  }
  if (sh.ty === 'el') {
    const [cx, cy] = vec(sh.p, f, [0, 0]), [w, h] = vec(sh.s, f, [0, 0]), rx = w / 2, ry = h / 2;
    return [[[cx, cy - ry, cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy], [cx + rx, cy, cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry],
      [cx, cy + ry, cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy], [cx - rx, cy, cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry]]];
  }
  if (sh.ty === 'rc') {
    const [cx, cy] = vec(sh.p, f, [0, 0]), [w, h] = vec(sh.s, f, [0, 0]), x = cx - w / 2, y = cy - h / 2;
    const line = (a, b, c, d) => [a, b, a, b, c, d, c, d];
    return [[line(x, y, x + w, y), line(x + w, y, x + w, y + h), line(x + w, y + h, x, y + h), line(x, y + h, x, y)]];
  }
  return [];
}
const cubic = (s, t) => { const u = 1 - t; return [u * u * u * s[0] + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6], u * u * u * s[1] + 3 * u * u * t * s[3] + 3 * u * t * t * s[5] + t * t * t * s[7]]; };
/// Draws the part of the contours between fractions a and b (0..1) of their total length.
function traceTrimmed(ctx, cs, a, b) {
  const pts = []; // polyline per contour, 16 steps per segment
  for (const segs of cs) { const line = []; for (const sg of segs) for (let k = line.length ? 1 : 0; k <= 16; k++) line.push(cubic(sg, k / 16)); pts.push(line); }
  const lens = pts.map((l) => { let d = 0; for (let k = 1; k < l.length; k++) d += Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]); return d; });
  const total = lens.reduce((x, y) => x + y, 0); if (!total) return;
  const draw = (from, to) => { // absolute lengths
    let base = 0;
    for (let c = 0; c < pts.length; c++) {
      const l = pts[c]; let acc = base, pen = false;
      for (let k = 1; k < l.length; k++) {
        const d = Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]), s0 = acc, s1 = acc + d; acc = s1;
        if (s1 < from || s0 > to || !d) continue;
        const t0 = Math.max(0, (from - s0) / d), t1 = Math.min(1, (to - s0) / d);
        const p0 = [l[k - 1][0] + (l[k][0] - l[k - 1][0]) * t0, l[k - 1][1] + (l[k][1] - l[k - 1][1]) * t0];
        const p1 = [l[k - 1][0] + (l[k][0] - l[k - 1][0]) * t1, l[k - 1][1] + (l[k][1] - l[k - 1][1]) * t1];
        if (!pen) { ctx.moveTo(p0[0], p0[1]); pen = true; }
        ctx.lineTo(p1[0], p1[1]);
      }
      base += lens[c];
    }
  };
  let s0 = a * total, s1 = b * total;
  if (s1 - s0 >= total - 1e-6) { draw(0, total); return; }
  s0 = ((s0 % total) + total) % total; s1 = s0 + (b - a) * total;
  if (s1 <= total) draw(s0, s1); else { draw(s0, total); draw(0, s1 - total); }
}
function trimRange(tms, f) {
  let a = 0, b = 1;
  for (const tm of tms) {
    let s0 = num(tm.s, f, 0) / 100, e0 = num(tm.e, f, 100) / 100; if (s0 > e0) [s0, e0] = [e0, s0];
    const off = num(tm.o, f, 0) / 360, len = b - a;
    const na = a + len * s0 + off * len, nb = a + len * e0 + off * len; a = na; b = nb;
  }
  return [a, b];
}
function traceShape(ctx, sh, f) {
  if (sh.ty === 'sh') tracePath(ctx, value(sh.ks, f));
  else if (sh.ty === 'el') {
    const [cx, cy] = vec(sh.p, f, [0, 0]), [w, h] = vec(sh.s, f, [0, 0]), rx = w / 2, ry = h / 2;
    ctx.moveTo(cx, cy - ry);
    ctx.bezierCurveTo(cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy);
    ctx.bezierCurveTo(cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry);
    ctx.bezierCurveTo(cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy);
    ctx.bezierCurveTo(cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry);
    ctx.closePath();
  } else if (sh.ty === 'rc') {
    const [cx, cy] = vec(sh.p, f, [0, 0]), [w, h] = vec(sh.s, f, [0, 0]);
    const r = Math.min(num(sh.r, f, 0), w / 2, h / 2), x = cx - w / 2, y = cy - h / 2;
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
    if (r) ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    if (r) ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    if (r) ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
    if (r) ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
const rgba = (c, o) => `rgba(${Math.round((c?.[0] ?? 0) * 255)},${Math.round((c?.[1] ?? 0) * 255)},${Math.round((c?.[2] ?? 0) * 255)},${Math.max(0, Math.min(1, o))})`;
function paint(ctx, style, f) {
  const o = num(style.o, f, 100) / 100;
  if (style.ty === 'fl' || style.ty === 'st') return rgba(value(style.c, f), o * (value(style.c, f)?.[3] ?? 1));
  // gradient: stops [offset, r, g, b] * count, then optional alpha stops
  const count = style.g?.p || 0, raw = value(style.g?.k, f) || [];
  const s = vec(style.s, f, [0, 0]), e = vec(style.e, f, [0, 0]);
  const g = style.t === 2 ? ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], Math.hypot(e[0] - s[0], e[1] - s[1])) : ctx.createLinearGradient(s[0], s[1], e[0], e[1]);
  for (let n = 0; n < count; n++) {
    const off = raw[n * 4], alpha = raw.length >= count * 4 + count * 2 ? raw[count * 4 + n * 2 + 1] : 1;
    g.addColorStop(Math.max(0, Math.min(1, off)), rgba([raw[n * 4 + 1], raw[n * 4 + 2], raw[n * 4 + 3]], alpha * o));
  }
  return g;
}
const LC = ['butt', 'butt', 'round', 'square'], LJ = ['miter', 'miter', 'round', 'bevel'];
function stylePath(ctx, style, f, alpha) {
  const p = paint(ctx, style, f);
  ctx.globalAlpha = alpha;
  if (style.ty === 'fl' || style.ty === 'gf') { ctx.fillStyle = p; ctx.fill(style.r === 2 ? 'evenodd' : 'nonzero'); }
  else { ctx.strokeStyle = p; ctx.lineWidth = num(style.w, f, 1); ctx.lineCap = LC[style.lc || 2]; ctx.lineJoin = LJ[style.lj || 2]; if (style.ml) ctx.miterLimit = style.ml; ctx.stroke(); }
}
const GEOMETRY = new Set(['sh', 'el', 'rc']), STYLES = new Set(['fl', 'st', 'gf', 'gs']);
const NO_TRIM = [];

/// Draws a list of shape items with the matrix m and opacity alpha.
function drawShapes(ctx, items, f, m, alpha, inherited, trims = NO_TRIM) {
  const tr = items.find((x) => x.ty === 'tr');
  if (tr) { const t = transform(tr, f); m = mul(m, t.m); alpha *= t.o; }
  for (let j = items.length - 1; j >= 0; j--) {
    const it = items[j]; if (it.hd) continue;
    const after = items.slice(j + 1).filter((x) => !x.hd);
    const styles = [...after.filter((x) => STYLES.has(x.ty)), ...inherited];
    const tms = [...after.filter((x) => x.ty === 'tm'), ...trims];
    if (it.ty === 'gr') drawShapes(ctx, it.it || [], f, m, alpha, styles, tms);
    else if (GEOMETRY.has(it.ty)) {
      const range = tms.length ? trimRange(tms, f) : null;
      if (range && range[1] - range[0] <= 1e-4) continue;
      for (let n = styles.length - 1; n >= 0; n--) {
        ctx.setTransform(...m); ctx.beginPath();
        if (range) traceTrimmed(ctx, contours(it, f), range[0], range[1]); else traceShape(ctx, it, f);
        stylePath(ctx, styles[n], f, alpha);
      }
    }
  }
}

function traceContours(ctx, cs) {
  for (const segs of cs) {
    if (!segs.length) continue;
    ctx.moveTo(segs[0][0], segs[0][1]);
    for (const s of segs) ctx.bezierCurveTo(s[2], s[3], s[4], s[5], s[6], s[7]);
    ctx.closePath();
  }
}
/// Clips the canvas to the layer's masks (add, subtract, intersect). Returns true when it saved the context.
function applyMasks(ctx, masks, f, m) {
  const list = (masks || []).filter((k) => k.mode && k.mode !== 'n');
  if (!list.length) return false;
  ctx.save(); ctx.setTransform(...m);
  const BIG = 1e5;
  for (let n = 0; n < list.length;) {
    const k = list[n];
    if (k.mode === 'a' && !k.inv) { // consecutive adds form one union
      ctx.beginPath();
      while (n < list.length && list[n].mode === 'a' && !list[n].inv) { traceContours(ctx, contours(list[n], f)); n++; }
      ctx.clip();
      continue;
    }
    ctx.beginPath();
    if (k.mode === 's' || k.inv) { ctx.rect(-BIG, -BIG, 2 * BIG, 2 * BIG); traceContours(ctx, contours(k, f)); ctx.clip('evenodd'); }
    else { traceContours(ctx, contours(k, f)); ctx.clip(); }
    n++;
  }
  return true;
}

function layerMatrix(layer, byInd, f, depth = 0) {
  const t = transform(layer.ks, f);
  if (layer.parent === undefined || depth > 20) return t;
  const parent = byInd.get(layer.parent);
  if (!parent) return t;
  const pt = layerMatrix(parent, byInd, f, depth + 1);
  return { m: mul(pt.m, t.m), o: t.o }; // a parent's opacity doesn't carry to children
}

function drawLayer(ctx, l, byInd, assets, f, m, alpha, depth) {
  if (l.hd || f < (l.ip ?? -Infinity) || f >= (l.op ?? Infinity)) return;
  const lt = layerMatrix(l, byInd, f), lm = mul(m, lt.m), la = alpha * lt.o;
  if (la <= 0) return;
  const masked = applyMasks(ctx, l.masksProperties, f, lm);
  if (l.ty === 4) drawShapes(ctx, l.shapes || [], f, lm, la, []);
  else if (l.ty === 0) {
    const a = assets.get(l.refId);
    if (a?.layers) drawLayers(ctx, a.layers, assets, l.tm ? num(l.tm, f, 0) * (a.fr || 60) : (f - (l.st || 0)) / (l.sr || 1), lm, la, depth + 1);
  }
  if (masked) ctx.restore();
}

/// A blank canvas the size of ctx's, for track mattes; null where none can be made.
const POOLS = new WeakMap(); // ctx -> [canvas, canvas], reused from frame to frame
function scratch(ctx, slot) {
  const w = ctx.canvas?.width, h = ctx.canvas?.height;
  if (!w || !h || typeof ctx !== 'object') return null;
  const pool = POOLS.get(ctx) || []; POOLS.set(ctx, pool);
  let c = pool[slot];
  if (!c || c.width !== w || c.height !== h) {
    c = globalThis.OffscreenCanvas ? new OffscreenCanvas(w, h) : globalThis.document?.createElement('canvas');
    if (!c) return null;
    c.width = w; c.height = h; pool[slot] = c;
  }
  const x = c.getContext('2d'); if (!x) return null;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, w, h);
  return c;
}

function drawLayers(ctx, layers, assets, f, m, alpha, depth = 0) {
  if (depth > 8) return;
  const byInd = new Map(layers.map((l) => [l.ind, l]));
  for (let n = layers.length - 1; n >= 0; n--) {
    const l = layers[n];
    if (l.td) continue; // a matte source is drawn only through the layer below it
    const matte = l.tt && n > 0 && layers[n - 1].td ? layers[n - 1] : null;
    const a = matte && scratch(ctx, 0), b = a && scratch(ctx, 1);
    if (!b) { drawLayer(ctx, l, byInd, assets, f, m, alpha, depth); continue; }
    // Track matte: the layer drawn alone, kept where the matte is (alpha) or isn't (inverted).
    const actx = a.getContext('2d'), bctx = b.getContext('2d');
    drawLayer(actx, l, byInd, assets, f, m, alpha, depth);
    drawLayer(bctx, matte, byInd, assets, f, m, 1, depth);
    actx.setTransform(1, 0, 0, 1, 0, 0); actx.globalAlpha = 1;
    actx.globalCompositeOperation = l.tt === 2 || l.tt === 4 ? 'destination-out' : 'destination-in';
    actx.drawImage(b, 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(a, 0, 0); ctx.restore();
  }
}

/// Draws frame f of anim into ctx, scaled to a size×size box.
export function drawFrame(ctx, anim, f, size) {
  const k = size / Math.max(anim.w || 512, anim.h || 512);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const assets = new Map((anim.assets || []).map((a) => [a.id, a]));
  drawLayers(ctx, anim.layers, assets, f, [k, 0, 0, k, 0, 0], 1);
  ctx.globalAlpha = 1;
}

/// Plays anim on a canvas in a loop while the canvas is in the page. Returns stop().
export function play(canvas, anim, { loops = Infinity, raf = globalThis.requestAnimationFrame?.bind(globalThis), now = () => performance.now() } = {}) {
  const ctx = canvas.getContext('2d'); if (!ctx || !raf) return () => {};
  const size = canvas.width, ip = anim.ip || 0, op = anim.op || 60, fr = anim.fr || 60;
  const t0 = now(); let stopped = false;
  const tick = () => {
    if (stopped || !canvas.isConnected) return;
    const elapsed = (now() - t0) / 1000 * fr, len = op - ip;
    if (elapsed >= len * loops) { drawFrame(ctx, anim, op - 1, size); return; }
    drawFrame(ctx, anim, ip + (elapsed % len), size);
    raf(tick);
  };
  tick();
  return () => { stopped = true; };
}
