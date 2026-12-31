// Checks of web/lottie.mjs (animated stickers) with a recording 2D context: keyframes and easing,
// transforms with parents, shapes and their styles, precomps, and .tgs unpacking.
// Usage: node check_lottie.mjs
import zlib from 'node:zlib';
import { loadTgs, value, transform, drawFrame, play } from '../web/lottie.mjs';

const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };
const close = (a, b, e = 1e-3) => Math.abs(a - b) < e;

function recorder() {
  const calls = [];
  const grad = () => ({ stops: [], addColorStop(o, c) { this.stops.push([o, c]); } });
  const ctx = new Proxy({ calls, globalAlpha: 1 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a) => { const g = grad(); calls.push([k, a, g]); return g; };
      return (...a) => calls.push([k, a, { fillStyle: t.fillStyle, strokeStyle: t.strokeStyle, lineWidth: t.lineWidth, globalAlpha: t.globalAlpha }]);
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return ctx;
}

// values: static, linear, eased, hold, split position
check('static value', value({ a: 0, k: 5 }, 10) === 5);
const lin = { a: 1, k: [{ t: 0, s: [0], o: { x: [0], y: [0] }, i: { x: [1], y: [1] } }, { t: 10, s: [100] }] };
check('linear keyframes', close(value(lin, 5)[0], 50) && value(lin, -1)[0] === 0 && value(lin, 20)[0] === 100);
const ease = { a: 1, k: [{ t: 0, s: [0], o: { x: [0.42], y: [0] }, i: { x: [0.58], y: [1] } }, { t: 10, s: [100] }] };
check('ease-in-out is slower at the ends', value(ease, 1)[0] < 10 && close(value(ease, 5)[0], 50, 0.5));
const hold = { a: 1, k: [{ t: 0, s: [1], h: 1 }, { t: 10, s: [2] }] };
check('hold keyframe', value(hold, 9)[0] === 1 && value(hold, 10)[0] === 2);
check('split position', JSON.stringify(value({ s: true, x: { a: 0, k: 3 }, y: { a: 0, k: 4 } }, 0)) === '[3,4]');
const pathKf = { a: 1, k: [{ t: 0, s: [{ c: true, v: [[0, 0], [10, 0]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]] }], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } }, { t: 2, s: [{ c: true, v: [[0, 10], [10, 10]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]] }] }] };
check('path morphing', close(value(pathKf, 1)[0].v[0][1], 5));

// transform: translate, rotate, scale around the anchor
const t = transform({ a: { k: [10, 10] }, p: { k: [100, 50] }, s: { k: [200, 200] }, r: { k: 90 }, o: { k: 50 } }, 0);
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const pt = apply(t.m, 20, 10);
check('transform: anchor, scale 200%, rotation 90°, position', close(pt[0], 100) && close(pt[1], 70) && t.o === 0.5);

// a sticker: a red square in a group, a parented null, a precomp with a green ellipse
const anim = {
  w: 512, h: 512, fr: 60, ip: 0, op: 60,
  assets: [{ id: 'comp', layers: [{ ty: 4, ind: 1, ip: 0, op: 60, ks: {}, shapes: [{ ty: 'el', p: { k: [0, 0] }, s: { k: [20, 20] } }, { ty: 'fl', c: { k: [0, 1, 0, 1] }, o: { k: 100 } }] }] }],
  layers: [
    { ty: 3, ind: 1, ip: 0, op: 60, ks: { p: { a: 1, k: [{ t: 0, s: [0, 0], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } }, { t: 60, s: [60, 0] }] } } },
    { ty: 4, ind: 2, parent: 1, ip: 0, op: 60, ks: { p: { k: [256, 256] } }, shapes: [
      { ty: 'gr', it: [
        { ty: 'rc', p: { k: [0, 0] }, s: { k: [100, 100] }, r: { k: 0 } },
        { ty: 'st', c: { k: [0, 0, 1, 1] }, o: { k: 100 }, w: { k: 4 }, lc: 2, lj: 2 },
        { ty: 'fl', c: { k: [1, 0, 0, 1] }, o: { k: 50 } },
        { ty: 'tr', p: { k: [0, 0] }, a: { k: [0, 0] }, s: { k: [100, 100] }, r: { k: 0 }, o: { k: 100 } },
      ] },
    ] },
    { ty: 0, ind: 3, refId: 'comp', ip: 0, op: 60, st: 0, ks: { p: { k: [100, 100] } } },
    { ty: 4, ind: 4, ip: 30, op: 60, ks: {}, shapes: [{ ty: 'el', p: { k: [0, 0] }, s: { k: [5, 5] } }, { ty: 'gf', t: 1, s: { k: [0, 0] }, e: { k: [10, 0] }, g: { p: 2, k: { k: [0, 1, 1, 1, 1, 0, 0, 0] } }, o: { k: 100 } }] },
  ],
};
const ctx = recorder();
drawFrame(ctx, anim, 30, 256);
const fills = ctx.calls.filter((c) => c[0] === 'fill').map((c) => c[2].fillStyle);
const strokes = ctx.calls.filter((c) => c[0] === 'stroke').map((c) => c[2]);
check('fill and stroke of the square, the ellipse in the precomp', fills.includes('rgba(255,0,0,0.5)') && fills.includes('rgba(0,255,0,1)') && strokes.length === 1 && strokes[0].strokeStyle === 'rgba(0,0,255,1)' && strokes[0].lineWidth === 4);
const order = ctx.calls.filter((c) => c[0] === 'fill' || c[0] === 'stroke').map((c) => c[0] === 'stroke' ? 'stroke' : c[2].fillStyle);
check('the upper style is drawn last (stroke over fill)', order.indexOf('stroke') > order.indexOf('rgba(255,0,0,0.5)'));
const moves = ctx.calls.filter((c) => c[0] === 'setTransform');
const sq = ctx.calls.findIndex((c) => c[0] === 'moveTo' && c[1][0] === -50 + 0 && c[1][1] === -50);
const sqT = ctx.calls.slice(0, sq).filter((c) => c[0] === 'setTransform').at(-1)[1];
check('parent null moves the square: half way at frame 30, scaled to the canvas', close(sqT[4], (256 + 30) * 0.5) && close(sqT[5], 256 * 0.5) && close(sqT[0], 0.5));
check('gradient layer appears from its in-point', ctx.calls.some((c) => c[0] === 'createLinearGradient') && moves.length > 3);
const early = recorder(); drawFrame(early, anim, 10, 256);
check('layer hidden before its in-point', !early.calls.some((c) => c[0] === 'createLinearGradient'));


// trim paths and masks
const trimAnim = { w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [
  { ty: 'rc', p: { k: [50, 50] }, s: { k: [40, 40] }, r: { k: 0 } },
  { ty: 'tm', s: { k: 0 }, e: { k: 50 }, o: { k: 0 }, m: 1 },
  { ty: 'st', c: { k: [0, 0, 0, 1] }, o: { k: 100 }, w: { k: 2 } },
] }] };
const tc = recorder(); drawFrame(tc, trimAnim, 0, 100);
const lines = tc.calls.filter((c) => c[0] === 'lineTo').map((c) => c[1]);
const lastPt = lines.at(-1);
check('trim path to 50% stops half way round the square', tc.calls.filter((c) => c[0] === 'moveTo').length === 1 && close(lastPt[0], 70) && close(lastPt[1], 70) && !tc.calls.some((c) => c[0] === 'bezierCurveTo'));
const offAnim = structuredClone(trimAnim); offAnim.layers[0].shapes[1] = { ty: 'tm', s: { k: 0 }, e: { k: 50 }, o: { k: 180 }, m: 1 };
const oc = recorder(); drawFrame(oc, offAnim, 0, 100);
check('trim offset 180° starts on the far side', close(oc.calls.find((c) => c[0] === 'moveTo')[1][0], 70) && close(oc.calls.find((c) => c[0] === 'moveTo')[1][1], 70));
const maskAnim = { w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, masksProperties: [
  { mode: 'a', pt: { k: { c: true, v: [[0, 0], [50, 0], [50, 50]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] } }, o: { k: 100 } },
  { mode: 's', pt: { k: { c: true, v: [[10, 10], [20, 10], [20, 20]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] } }, o: { k: 100 } },
], shapes: [{ ty: 'rc', p: { k: [50, 50] }, s: { k: [100, 100] }, r: { k: 0 } }, { ty: 'fl', c: { k: [1, 0, 0, 1] }, o: { k: 100 } }] }] };
const mc = recorder(); drawFrame(mc, maskAnim, 0, 100);
const names = mc.calls.map((c) => c[0]);
check('masks clip the layer (add, then subtract with even-odd) and restore after', names.indexOf('save') < names.indexOf('clip') && names.filter((n) => n === 'clip').length === 2 && mc.calls.find((c) => c[0] === 'clip' && c[1][0] === 'evenodd') && names.indexOf('restore') > names.indexOf('fill'));


// track matte: drawn on scratch canvases and combined
const scratchCtxs = [];
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { const c = recorder(); scratchCtxs.push(c); return c; } };
const matteAnim = { w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [
  { ty: 4, ind: 1, td: 1, ip: 0, op: 30, ks: {}, shapes: [{ ty: 'el', p: { k: [50, 50] }, s: { k: [50, 50] } }, { ty: 'fl', c: { k: [0, 0, 0, 1] }, o: { k: 100 } }] },
  { ty: 4, ind: 2, tt: 2, ip: 0, op: 30, ks: {}, shapes: [{ ty: 'rc', p: { k: [50, 50] }, s: { k: [100, 100] }, r: { k: 0 } }, { ty: 'fl', c: { k: [1, 0, 0, 1] }, o: { k: 100 } }] }] };
const mt = recorder(); mt.canvas = { width: 100, height: 100 };
drawFrame(mt, matteAnim, 0, 100);
const layerCtx = scratchCtxs.find((c) => c.calls.some((x) => x[0] === 'drawImage'));
check('inverted track matte cuts the matte out of the layer', layerCtx?.globalCompositeOperation === 'destination-out' && mt.calls.some((c) => c[0] === 'drawImage') && !mt.calls.some((c) => c[0] === 'fill'));
delete globalThis.OffscreenCanvas;

// .tgs unpacking and the play loop
const tgs = zlib.gzipSync(Buffer.from(JSON.stringify(anim)));
const back = await loadTgs(tgs);
check('.tgs unpacks to the animation', back.layers.length === 4 && back.fr === 60);
let bad = ''; try { await loadTgs(zlib.gzipSync(Buffer.from('{"x":1}'))); } catch (e) { bad = e.message; }
check('not a Lottie file is refused', bad.includes('not a Lottie'));
let frames = 0, clock = 0; const queue = [];
const canvas = { width: 128, isConnected: true, getContext: () => { const c = recorder(); const orig = c.clearRect; return new Proxy(c, { get(t2, k) { if (k === 'clearRect') return () => { frames++; }; return t2[k]; }, set(t2, k, v) { t2[k] = v; return true; } }); } };
const stop = play(canvas, anim, { raf: (f) => queue.push(f), now: () => clock });
for (let i = 0; i < 5; i++) { clock += 16; queue.shift()?.(); }
stop(); queue.shift()?.();
check('play draws a frame per tick and stops', frames === 6);

console.log(fails.length ? 'LOTTIE FAIL' : 'LOTTIE OK');
process.exit(fails.length ? 1 : 0);
