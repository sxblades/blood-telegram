// Resolves extensionless TS imports and stubs bare npm packages (we only load pure parts of GramJS).
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('.') && ctx.parentURL?.startsWith('file:')) {
    const base = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    for (const c of [base, base + '.ts', base + '.js', path.join(base, 'index.ts'), path.join(base, 'index.js')]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return { url: pathToFileURL(c).href, shortCircuit: true, format: c.endsWith('.ts') ? 'module-typescript' : 'module' };
    }
  }
  if (spec.endsWith('.ts') || (spec.startsWith('/') )) {
    const f = spec.startsWith('file:') ? fileURLToPath(spec) : spec.startsWith('/') ? spec : path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    if (fs.existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true, format: f.endsWith('.ts') ? 'module-typescript' : 'module' };
  }
  if (!spec.startsWith('.') && !spec.startsWith('/') && !spec.startsWith('node:') && !spec.startsWith('file:')) {
    // Use the real package when telegram-tt's node_modules has it (after its npm install).
    try { return await next(spec, ctx); } catch {}
    // Stubs: only names the loaded modules import; gzip goes to node:zlib (not on the measured paths).
    const src = "import zlib from 'node:zlib';export default {};export const IGE=class{};export const Mutex=class{};export const CTR=class{};export const gunzipSync=(b)=>new Uint8Array(zlib.gunzipSync(b));export const gzipSync=(b)=>new Uint8Array(zlib.gzipSync(b));";
    return { url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true };
  }
  return next(spec, ctx);
}
