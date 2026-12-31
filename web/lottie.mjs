// A small Lottie player for Telegram's animated stickers (.tgs = gzipped Lottie JSON).
// It draws on a 2D canvas context and covers what stickers use: shape, null and precomp layers,
// parenting, animated transforms, paths, ellipses, rectangles, fills, strokes, gradients.
// Not covered: masks, mattes, trim paths, repeaters, text and image layers (they are skipped).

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

/// Draws a list of shape items with the matrix m and opacity alpha.
function drawShapes(ctx, items, f, m, alpha, inherited) {
  const tr = items.find((x) => x.ty === 'tr');
  if (tr) { const t = transform(tr, f); m = mul(m, t.m); alpha *= t.o; }
  for (let j = items.length - 1; j >= 0; j--) {
    const it = items[j]; if (it.hd) continue;
    const styles = [...items.slice(j + 1).filter((x) => STYLES.has(x.ty) && !x.hd), ...inherited];
    if (it.ty === 'gr') drawShapes(ctx, it.it || [], f, m, alpha, styles);
    else if (GEOMETRY.has(it.ty)) {
      for (let n = styles.length - 1; n >= 0; n--) {
        ctx.setTransform(...m); ctx.beginPath(); traceShape(ctx, it, f);
        stylePath(ctx, styles[n], f, alpha);
      }
    }
  }
}

function layerMatrix(layer, byInd, f, depth = 0) {
  const t = transform(layer.ks, f);
  if (layer.parent === undefined || depth > 20) return t;
  const parent = byInd.get(layer.parent);
  if (!parent) return t;
  const pt = layerMatrix(parent, byInd, f, depth + 1);
  return { m: mul(pt.m, t.m), o: t.o }; // a parent's opacity doesn't carry to children
}

function drawLayers(ctx, layers, assets, f, m, alpha, depth = 0) {
  if (depth > 8) return;
  const byInd = new Map(layers.map((l) => [l.ind, l]));
  for (let n = layers.length - 1; n >= 0; n--) {
    const l = layers[n];
    if (l.hd || f < (l.ip ?? -Infinity) || f >= (l.op ?? Infinity) || l.td) continue;
    const lt = layerMatrix(l, byInd, f), lm = mul(m, lt.m), la = alpha * lt.o;
    if (la <= 0) continue;
    if (l.ty === 4) drawShapes(ctx, l.shapes || [], f, lm, la, []);
    else if (l.ty === 0) {
      const a = assets.get(l.refId); if (!a?.layers) continue;
      const local = l.tm ? num(l.tm, f, 0) * (a.fr || 60) : (f - (l.st || 0)) / (l.sr || 1);
      drawLayers(ctx, a.layers, assets, local, lm, la, depth + 1);
    }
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
