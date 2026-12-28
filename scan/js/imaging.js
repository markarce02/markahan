// Finds a sheet in a photo and reads it. The QR code gives a first guess of
// where the page is; the black squares then pin it down precisely.
import { MARK, MARKERS, QR, ID_ROWS, decodeQR } from './layout.js';

export function solveH(pairs) { // least-squares homography, page mm -> pixels
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  const S = 100; // keeps the numbers well scaled
  for (const [[X, Y], [u, v]] of pairs) {
    const x = X / S, y = Y / S;
    for (const r of [[x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]])
      for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) A[i][j] += r[i] * r[j];
  }
  for (let i = 0; i < 8; i++) {
    let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < 8; r++) if (r !== i) { const k = A[r][i] / A[i][i]; for (let c = i; c < 9; c++) A[r][c] -= k * A[i][c]; }
  }
  const h = A.map((r, i) => r[8] / r[i]);
  return (X, Y) => { const x = X / S, y = Y / S, w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
}

export function toGray(img) {
  const { data, width, height } = img, g = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  return { g, w: width, h: height };
}

function darkBlobs({ g, w, h }, win) {
  const I = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
  const dark = new Uint8Array(w * h), r = Math.max(8, win >> 1);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r);
      const sum = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      if (g[y * w + x] * (x1 - x0) * (y1 - y0) < sum * 0.62) dark[y * w + x] = 1;
    }
  }
  const out = [], stack = new Int32Array(w * h);
  for (let s = 0; s < dark.length; s++) {
    if (!dark[s]) continue;
    let top = 0, n = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s; dark[s] = 0;
    while (top) {
      const p = stack[--top], x = p % w, y = (p / w) | 0;
      n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && dark[p - 1]) { dark[p - 1] = 0; stack[top++] = p - 1; }
      if (x < w - 1 && dark[p + 1]) { dark[p + 1] = 0; stack[top++] = p + 1; }
      if (y && dark[p - w]) { dark[p - w] = 0; stack[top++] = p - w; }
      if (y < h - 1 && dark[p + w]) { dark[p + w] = 0; stack[top++] = p + w; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n > 20 && n / (bw * bh) > 0.48 && bw / bh < 2.2 && bh / bw < 2.2) out.push({ x: sx / n + 0.5, y: sy / n + 0.5, n });
  }
  return out;
}

export function scaleCanvas(src, sw, sh, max) {
  const k = Math.min(1, max / Math.max(sw, sh)), c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
}

// Returns { meta, map(X, Y) -> pixel, points } or { error }.
// Grainy photos often decode only after shrinking, which averages the grain away.
function shrink(img, k) {
  const w = Math.floor(img.width / k), h = Math.floor(img.height / k), d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, p = 0; y < h; y++) {
    const y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
    for (let x = 0; x < w; x++, p += 4) {
      const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)); let r = 0, n = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const q = (j * img.width + i) * 4; r += img.data[q] * 77 + img.data[q + 1] * 150 + img.data[q + 2] * 29; n++; }
      d[p] = d[p + 1] = d[p + 2] = r / n / 256; d[p + 3] = 255;
    }
  }
  return { data: d, width: w, height: h };
}
function findQR(img, sizes) {
  const big = Math.max(img.width, img.height), used = new Set();
  for (const s of sizes) {
    const k = Math.max(1, big / s), id = k.toFixed(2); if (used.has(id)) continue; used.add(id);
    const im = k === 1 ? img : shrink(img, k), qr = window.jsQR(im.data, im.width, im.height, { inversionAttempts: 'dontInvert' });
    if (!qr) continue;
    const L = {}; for (const n of ['topLeftCorner', 'topRightCorner', 'bottomLeftCorner', 'bottomRightCorner']) L[n] = { x: qr.location[n].x * k, y: qr.location[n].y * k };
    return { data: qr.data, location: L };
  }
  return null;
}
export function locate(img, sizes = [1500, 1000, 760, 2600, 1250]) {
  const qr = findQR(img, sizes);
  if (!qr) return { error: 'noqr' };
  const meta = decodeQR(qr.data);
  if (!meta) return { error: 'otherqr' };
  const L = qr.location, P = (p) => [p.x, p.y], q = QR.size;
  const base = [[[QR.x, QR.y], P(L.topLeftCorner)], [[QR.x + q, QR.y], P(L.topRightCorner)], [[QR.x, QR.y + q], P(L.bottomLeftCorner)], [[QR.x + q, QR.y + q], P(L.bottomRightCorner)]];
  const gray = toGray(img);
  const side = Math.hypot(L.topRightCorner.x - L.topLeftCorner.x, L.topRightCorner.y - L.topLeftCorner.y) / q; // px per mm
  const blobs = darkBlobs(gray, side * MARK * 4);
  const found = {}, pairs = [...base];
  let H = solveH(pairs); if (!H) return { error: 'geometry' };
  // Nearest square first; every hit makes the next guess better.
  for (const [k, tol] of [['tr', 8], ['tl', 26], ['mr', 26], ['br', 26], ['ml', 22], ['bl', 22]]) {
    const [X, Y] = MARKERS[k], [px, py] = H(X, Y), a = H(X - 4, Y), b = H(X + 4, Y), c = H(X, Y - 4), d = H(X, Y + 4);
    const area = Math.abs((b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])), mm = Math.sqrt(area) / MARK;
    let best = null, bd = tol * mm;
    for (const o of blobs) {
      if (o.n < area * 0.4 || o.n > area * 2.3 || Object.values(found).includes(o)) continue;
      const dist = Math.hypot(o.x - px, o.y - py); if (dist < bd) { bd = dist; best = o; }
    }
    if (!best) continue;
    found[k] = best; pairs.push([[X, Y], [best.x, best.y]]);
    // Markers are far more accurate than the QR corners, so drop those once we can.
    const m = pairs.slice(4);
    H = solveH(m.length >= 4 && found.tl && found.tr && (found.bl || found.ml) && (found.br || found.mr) ? m : pairs) || H;
  }
  if (!found.tl || !found.tr || !found.bl || !found.br) return { error: 'corners', meta };
  const at = (...ks) => solveH(ks.map((k) => [MARKERS[k], [found[k].x, found[k].y]]));
  const full = at('tl', 'tr', 'bl', 'br'), mids = found.ml && found.mr;
  if (!full) return { error: 'geometry', meta };
  const up = mids && at('tl', 'tr', 'ml', 'mr'), low = mids && at('ml', 'mr', 'bl', 'br');
  const map = mids && up && low ? (X, Y) => (Y < 148.5 ? up(X, Y) : low(X, Y)) : full;
  return { meta, map, points: Object.fromEntries(Object.entries(found).map(([k, o]) => [k, [o.x, o.y]])) };
}

const sampler = ({ g, w, h }) => (x, y) => {
  x -= 0.5; y -= 0.5; const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return 255;
  const fx = x - x0, fy = y - y0, p = y0 * w + x0;
  return (g[p] * (1 - fx) + g[p + 1] * fx) * (1 - fy) + (g[p + w] * (1 - fx) + g[p + w + 1] * fx) * fy;
};

function readRow(bubbles, map, at) {
  const near = [];
  for (const b of bubbles) for (const [dx, dy] of [[-3.3, -3.1], [3.3, -3.1], [-3.3, 3.1], [3.3, 3.1], [0, -3.2], [0, 3.2]]) near.push(at(...map(b.x + dx, b.y + dy)));
  near.sort((a, b) => a - b); const white = near[Math.floor(near.length * 0.7)] || 255;
  const fill = bubbles.map((b) => {
    let s = 0, n = 0;
    for (let dy = -1.6; dy <= 1.61; dy += 0.4) for (let dx = -1.6; dx <= 1.61; dx += 0.4) if (dx * dx + dy * dy <= 2.6) { s += 1 - Math.min(1, at(...map(b.x + dx, b.y + dy)) / white); n++; }
    return s / n;
  });
  const order = fill.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]), [a, b] = order;
  const base = order.slice(1).reduce((t, o) => t + o[0], 0) / Math.max(1, order.length - 1);
  if (a[0] < 0.2) return { pick: -1, flag: '', fill };
  if (b[0] > 0.24 && b[0] > a[0] * 0.55) return { pick: a[1], flag: 'double', fill };
  if (a[0] < 0.33 || a[0] - base < 0.17) return { pick: a[1], flag: 'faint', fill };
  return { pick: a[1], flag: '', fill };
}

// Cuts a written-answer box out of the photo, flattens the lighting, trims it to the ink.
const PPM = 9, INSET = 0.9;
export function readBox(l, map, at) {
  const w = Math.round((l.w - 2 * INSET) * PPM), h = Math.round((l.h - 2 * INSET) * PPM), px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = at(...map(l.x + INSET + (x + 0.5) / PPM, l.y + INSET + (y + 0.5) / PPM));
  const T = 72, tiles = Math.max(1, Math.round(w / T)), bg = [];
  for (let t = 0; t < tiles; t++) {
    const v = []; for (let y = 0; y < h; y += 3) for (let x = Math.floor(t * w / tiles); x < (t + 1) * w / tiles; x += 3) v.push(px[y * w + x]);
    v.sort((a, b) => a - b); bg.push(v[Math.floor(v.length * 0.8)] || 255);
  }
  const g = new Uint8Array(w * h); let ink = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
  const cols = new Uint16Array(w), rows = new Uint16Array(h);
  for (let x = 0; x < w; x++) {
    const t = Math.max(0, Math.min(tiles - 1, (x + 0.5) * tiles / w - 0.5)), a = Math.floor(t), b = Math.min(tiles - 1, a + 1), white = bg[a] + (bg[b] - bg[a]) * (t - a);
    for (let y = 0; y < h; y++) {
      const v = px[y * w + x] / white; g[y * w + x] = Math.max(0, Math.min(255, (v - 0.2) / 0.74 * 255));
      if (v < 0.76) { ink++; cols[x]++; rows[y]++; }
    }
  }
  for (let x = 0; x < w; x++) if (cols[x] > 1) { x0 = Math.min(x0, x); x1 = x; }
  for (let y = 0; y < h; y++) if (rows[y] > 1) { y0 = Math.min(y0, y); y1 = y; }
  const blank = ink / (PPM * PPM) < 0.9 || x1 <= x0 || y1 <= y0;
  const pad = 12;
  if (blank) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; } else { x0 = Math.max(0, x0 - pad); x1 = Math.min(w - 1, x1 + pad); y0 = Math.max(0, y0 - pad); y1 = Math.min(h - 1, y1 + pad); }
  const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  const cx = c.getContext('2d'), im = cx.createImageData(c.width, c.height);
  for (let y = 0, p = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, p += 4) { im.data[p] = im.data[p + 1] = im.data[p + 2] = g[(y + y0) * w + x + x0]; im.data[p + 3] = 255; }
  cx.putImageData(im, 0, 0);
  return { blank, image: blank ? '' : c.toDataURL('image/jpeg', 0.88) };
}

export function readSheet(img, found, fields, hasId) {
  const gray = toGray(img), at = sampler(gray), { map } = found, answers = {};
  for (const f of fields) {
    if (f.kind === 'bubbles') { const r = readRow(f.bubbles, map, at); answers[f.item.i] = { pick: r.pick, flag: r.flag }; const a = f.bubbles[0], z = f.bubbles[f.bubbles.length - 1]; if (r.flag) answers[f.item.i].image = readBox({ x: a.x - 4, y: a.y - 3.9, w: z.x - a.x + 8, h: 7.8 }, map, at).image; }
    else answers[f.item.i] = { lines: f.lines.map((l) => { const b = readBox(l, map, at); return { blank: b.blank, image: b.image, text: null, conf: null }; }) };
  }
  let no = found.meta.no;
  if (hasId && !no) { const [t, o] = ID_ROWS.map((r) => readRow(r, map, at)); no = t.pick >= 0 && o.pick >= 0 && !t.flag && !o.flag ? t.pick * 10 + o.pick : 0; }
  return { no, answers };
}

// Blur check: average edge strength around the markers and QR, 0..1 or so.
export function sharpness(img, found) {
  const { g, w, h } = toGray(img); let s = 0, n = 0;
  for (const [mx, my] of Object.values(found.points)) {
    const r = Math.round(w / 40); let peak = 0;
    for (let x = Math.max(1, mx - r | 0); x < Math.min(w - 2, mx + r); x++) { const p = Math.min(h - 1, my | 0) * w + x; peak = Math.max(peak, Math.abs(g[p + 1] - g[p - 1])); }
    s += peak / 255; n++;
  }
  return n ? s / n : 0;
}
