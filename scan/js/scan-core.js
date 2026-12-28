// What happens to each camera picture. Runs in scan-worker.js so the screen stays smooth, or on the page itself on older phones.
import { findPages, readPages, locateQR, readSheet, unbend, flattenPixels, sharpness, dotsPerMm } from './imaging.js';

const sheets = {};
function grab(name, src, w, h) { // reuses its canvases, so no memory is wasted between pictures
  let c = sheets[name]; if (!c) c = sheets[name] = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = (c.x ||= c.getContext('2d', { willReadFrequently: true })); x.imageSmoothingQuality = 'medium'; x.drawImage(src, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}
const scaled = (pts, k) => pts && Object.fromEntries(Object.entries(pts).map(([n, p]) => [n, [p[0] * k, p[1] * k]]));
let held = null, before = null, tick = 0, same = 0;

// Looks at a small copy first. The full picture is only read once a page is there and holding still.
export function look(src, sw, sh, { locked = false } = {}) {
  const top = Math.max(sw, sh), fit = Math.min(1, 2560 / top), w = Math.round(sw * fit), h = Math.round(sh * fit), k = Math.max(1, Math.max(w, h) / 1280);
  const small = grab('small', src, Math.round(w / k), Math.round(h / k)), short = Math.min(small.width, small.height), pages = findPages(small), out = { w, h }; held = null;
  let img, f;
  if (pages.length) {
    const p = pages[0], pts = Object.fromEntries(Object.entries(p.found).map(([n, o]) => [n, [o.x, o.y]])), move = before ? Math.max(...Object.keys(pts).map((n) => Math.hypot(pts[n][0] - before[n][0], pts[n][1] - before[n][1]))) : 1e9;
    before = pts; out.points = scaled(pts, k); out.wide = p.size / short;
    if (move > short * 0.012) return { ...out, moving: true };
    if (locked && ++same % 8) return { ...out, same: true };
    img = grab('full', src, w, h); f = readPages(img, pages, k);
    if (!f?.map && tick++ % 3 === 0) { const q = locateQR(img, [[1280], [850], [2560]][Math.floor(tick / 3) % 3]); if (q.map) f = q; } // curved pages can still be placed from the QR code
  } else {
    before = null; if (tick++ % 3) return { ...out, error: 'noqr' };
    const size = tick % 2 ? 1280 : 850, q = locateQR(small, [size]); if (!q.map) return { ...out, error: q.error };
    img = grab('full', src, w, h); f = locateQR(img, [size]);
  }
  if (!f?.map) return { ...out, error: f?.error || 'code' };
  held = { img, f }; return { ...out, points: f.points, meta: f.meta, no: f.meta.no || readSheet(img, f, [], true).no, dots: dotsPerMm(f), sharp: sharpness(img, f) };
}
// Reads the answers from a picture and straightens it.
export function takeFrom(img, f, fields, hasId) {
  const u = unbend(img, f, fields, hasId), got = readSheet(img, u, fields, hasId); return { ...got, flat: flattenPixels(img, u) };
}
export function take(fields, hasId) { if (!held) throw new Error('No picture to read'); return takeFrom(held.img, held.f, fields, hasId); }
export function forget() { held = before = null; same = tick = 0; }
