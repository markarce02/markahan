// Page side of the camera scanner: hands pictures to the worker, or does the work here if the phone cannot.
import * as core from './scan-core.js';

let worker = null, tried = false, seq = 0; const waiting = new Map();
function drop() { worker?.terminate(); worker = null; for (const j of waiting.values()) j.rej(new Error('The scanner restarted')); waiting.clear(); }
function send(m, move = []) { return new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); worker.postMessage({ ...m, id }, move); }); }
export async function openScanner() {
  if (!tried) {
    tried = true;
    try {
      if (typeof OffscreenCanvas === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) throw 0;
      worker = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { const j = waiting.get(data.id); waiting.delete(data.id); if (j) data.error ? j.rej(new Error(data.error)) : j.res(data.r); };
      worker.onerror = drop;
      await Promise.race([send({ do: 'forget' }), new Promise((_, rej) => setTimeout(rej, 6000))]);
    } catch { drop(); }
  } else if (worker) await send({ do: 'forget' }); else core.forget();
  return !!worker;
}
async function shot(video, max) { // a small copy is quicker to hand over; phones that cannot shrink it send it whole
  const w = video.videoWidth, h = video.videoHeight, k = max / Math.max(w, h);
  if (k < 1) try { return await createImageBitmap(video, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'medium' }); } catch { /* whole picture instead */ }
  return createImageBitmap(video);
}
let following = false;
// Resolves to what was found, with at: when that picture was taken.
export async function look(video, { locked, forms } = {}) {
  let at = performance.now(); const w = video.videoWidth, h = video.videoHeight;
  if (!worker) return { ...core.look(video, w, h, { locked, forms }), at };
  let frame = await shot(video, following ? 640 : 1280), r = await send({ do: 'look', frame, w, h, locked }, [frame]);
  if (r.ready) { at = performance.now(); frame = await createImageBitmap(video); r = await send({ do: 'look', frame, w, h, go: true, forms }, [frame]); }
  following = !!r.points; return { ...r, at };
}
export const take = async (fields, hasId) => (worker ? send({ do: 'take', fields, hasId }) : core.take(fields, hasId));
