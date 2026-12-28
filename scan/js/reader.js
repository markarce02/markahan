// Main-thread side of the handwriting reader: download, start, one-at-a-time jobs.
import { CONFIG } from './config.js';
export const READER_CACHE = 'markahan-scan-reader-v1';
// The third value is how many pieces a file is split into, because GitHub's upload page rejects large files.
export const READER_FILES = [['model/encoder.onnx', 23082942, 4], ['model/decoder.onnx', 40527613, 7], ['model/vocab.json', 734550], ['vendor/ort-wasm-simd-threaded.wasm', 14264838, 3]];
export const READER_MB = Math.round(READER_FILES.reduce((a, f) => a + f[1], 0) / 1048576);
const url = (p) => new URL(p, document.baseURI).href;

async function piece(f) { // next to the app, or in one of the upload folders
  for (const at of ['', ...CONFIG.readerFolders]) { const r = await fetch(url(at + f)); if (r.ok && r.body) return r; if (r.status !== 404) throw new Error(`Could not download ${f} (${r.status})`); }
  throw new Error(`Could not find ${f} on the website.`);
}
export async function readerReady() {
  if (!('caches' in window)) return false;
  const c = await caches.open(READER_CACHE);
  for (const [p] of READER_FILES) if (!(await c.match(url(p)))) return false;
  return true;
}
export async function downloadReader(onProgress) {
  const c = await caches.open(READER_CACHE), total = READER_FILES.reduce((a, f) => a + f[1], 0); let done = 0;
  for (const [p, size, pieces] of READER_FILES) {
    if (await c.match(url(p))) { done += size; onProgress(done / total); continue; }
    const parts = []; let got = 0;
    for (const f of pieces ? Array.from({ length: pieces }, (_, i) => `${p}.${i + 1}`) : [p]) {
      const r = await piece(f);
      for (const rd = r.body.getReader(); ;) { const { done: end, value } = await rd.read(); if (end) break; parts.push(value); got += value.length; onProgress(Math.min(0.99, (done + got) / total)); }
    }
    if (got < size * 0.98) throw new Error('The download was cut off. Try again.');
    await c.put(url(p), new Response(new Blob(parts), { headers: { 'Content-Type': p.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }));
    done += size;
  }
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }
  onProgress(1);
}

let worker = null, starting = null, seq = 0; const waiting = new Map();
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function start(threads) {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('./reader-worker.js', import.meta.url), { type: 'module' });
    const fail = (m) => { w.terminate(); rej(new Error(m)); };
    w.onerror = (e) => { fail(e.message || 'The reader could not start'); for (const j of waiting.values()) j.rej(new Error('The reader stopped')); waiting.clear(); worker = starting = null; };
    w.onmessage = ({ data }) => {
      if (data.type === 'ready') { worker = w; res(); } else if (data.type === 'failed') fail(data.error);
      else { const j = waiting.get(data.id); waiting.delete(data.id); if (j) data.error ? j.rej(new Error(data.error)) : j.res(data); }
    };
    w.postMessage({ type: 'init', threads });
  });
}
export function startReader() {
  const n = crossOriginIsolated && !apple ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1;
  return starting ||= start(n).catch((e) => (n > 1 ? start(1) : Promise.reject(e))).catch((e) => { starting = null; throw e; });
}
export async function readImage(dataUrl) {
  await startReader();
  const im = new Image(); im.src = dataUrl; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4];
  return new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); worker.postMessage({ type: 'read', id, g, w: c.width, h: c.height }, [g.buffer]); });
}
