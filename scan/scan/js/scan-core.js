// What happens to each camera picture. Runs in scan-worker.js so the screen stays smooth, or on the page itself on older phones.
import { findPages, readPages, locateQR, readSheet, unbend, flattenPixels, sharpness, dotsPerMm } from './imaging.js';

const sheets = {};
function grab(name, src, w, h) { // reuses its canvases, so no memory is wasted between pictures
  let c = sheets[name]; if (!c) c = sheets[name] = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = (c.x ||= c.getContext('2d', { willReadFrequently: true })); x.imageSmoothingQuality = 'medium'; x.drawImage(src, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}
const scaled = (pts, k) => pts && Object.fromEntries(Object.entries(pts).map(([n, p]) => [n, [p[0] * k, p[1] * k]]));
const far = (a, b) => Math.max(...Object.keys(a).map((n) => Math.hypot(a[n][0] - b[n][0], a[n][1] - b[n][1])));
const STILL = 130; // milliseconds
let held = null, trail = [], tick = 0, same = 0, readAt = 0;

// Follows a page in small copies. The full picture is only read once a page is there and has held still for a moment:
// until then the answer is { ready }, and the caller sends the full picture with go set. sw, sh: size of the camera picture.
export function look(src, sw, sh, { locked = false, go = false, direct = true, forms = [] } = {}) {
  const now = performance.now(), top = Math.max(sw, sh), fit = Math.min(1, 2560 / top), w = Math.round(sw * fit), h = Math.round(sh * fit), short = Math.min(w, h), out = { w, h }; held = null;
  const see = (name, max) => { const k = Math.max(1, Math.max(w, h) / max), img = grab(name, src, Math.round(w / k), Math.round(h / k)); return { k, img, pages: findPages(img) }; };
  const pointsOf = (s, g) => scaled(Object.fromEntries(Object.entries(g.found).map(([n, o]) => [n, [o.x, o.y]])), s.k);
  if (!go) {
    const quick = trail.length ? see('tiny', 640) : null, s = quick?.pages.length ? quick : see('small', 1280); // a tiny copy is enough to follow a page
    if (s.pages.length) {
      let g = s.pages[0], pts = pointsOf(s, g); const was = trail[trail.length - 1]?.pts; // stays with the page it was following
      if (was) for (const o of s.pages.slice(1)) { const q = pointsOf(s, o); if (far(q, was) < far(pts, was) * 0.6) { g = o; pts = q; } }
      out.points = pts; out.wide = g.size;
      trail.push({ at: now, pts }); while (trail.length > 2 && now - trail[1].at >= STILL) trail.shift(); // keeps one position from just before the last moment
      if (now - trail[0].at < STILL || trail.some((t) => far(t.pts, pts) > short * 0.012)) return { ...out, moving: true };
      if (locked && ++same % 12) return { ...out, same: true };
      if (now - readAt < 220) return { ...out, resting: true };
    } else {
      trail = []; if (tick++ % 3) return { ...out, error: 'noqr' };
      const q = locateQR(s.img, [tick % 2 ? 1280 : 850]); if (!q.map) return { ...out, error: q.error };
    }
    if (!direct) return { ...out, ready: true };
  }
  const s = see('small', 1280), img = grab('full', src, w, h); let f;
  if (s.pages.length) { out.points = pointsOf(s, s.pages[0]); out.wide = s.pages[0].size; f = readPages(img, s.pages, s.k, forms); } else f = locateQR(img, [1280, 850]);
  readAt = performance.now(); if (!f?.map) return { ...out, error: f?.error || 'code' };
  held = { img, f }; return { ...out, points: f.points, meta: f.meta, no: f.meta.no || readSheet(img, f, [], true).no, wmm: f.geo.w, dots: dotsPerMm(f), sharp: sharpness(img, f) };
}
// Reads the answers from a picture and straightens it.
export function takeFrom(img, f, fields, hasId) {
  const u = unbend(img, f, fields, hasId), got = readSheet(img, u, fields, hasId); return { ...got, flat: flattenPixels(img, u) };
}
export function take(fields, hasId) { if (!held) throw new Error('No picture to read'); return takeFrom(held.img, held.f, fields, hasId); }
export function forget() { held = null; trail = []; same = tick = readAt = 0; }
