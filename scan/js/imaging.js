// Finds a sheet in a photo and reads it. First it looks for the six black squares and reads the
// code from the straightened page, which works for small, tilted and slightly blurry sheets. If that
// fails, the QR code gives a first guess of where the page is and the squares pin it down.
import { geo, variant, decodeQR } from './layout.js';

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
    const im = k === 1 ? img : shrink(img, k), qr = globalThis.jsQR(im.data, im.width, im.height, { inversionAttempts: 'dontInvert' });
    if (!qr) continue;
    const L = {}; for (const n of ['topLeftCorner', 'topRightCorner', 'bottomLeftCorner', 'bottomRightCorner']) L[n] = { x: qr.location[n].x * k, y: qr.location[n].y * k };
    return { data: qr.data, location: L };
  }
  return null;
}
function pageMap(found, { markers: MARKERS, h }) { // two halves, so a page bent across the middle still lines up
  const at = (...ks) => solveH(ks.map((k) => [MARKERS[k], [found[k].x, found[k].y]]));
  const full = at('tl', 'tr', 'bl', 'br'), mids = found.ml && found.mr, up = mids && at('tl', 'tr', 'ml', 'mr'), low = mids && at('ml', 'mr', 'bl', 'br');
  return mids && up && low ? (X, Y) => (Y < h / 2 ? up(X, Y) : low(X, Y)) : full;
}
const result = (meta, map, found, geo) => ({ meta, map, geo, points: Object.fromEntries(Object.entries(found).map(([k, o]) => [k, [o.x, o.y]])) });

// A shaded circle can look like a corner square from afar. A real one is dark out to its corners and has clear paper around it.
const RING = [[1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
function areSquares(at, map, G) {
  return Object.values(G.markers).every(([X, Y]) => {
    const spot = (r) => RING.map(([a, b]) => at(...map(X + a * r * G.M, Y + b * r * G.M))), inn = spot(0.36), out = spot(0.76), mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, i = mean(inn), o = mean(out);
    return i < o * 0.8 && Math.max(...inn) < (i + o) / 2 && Math.min(...out) > (i + o) / 2 - (o - i) * 0.2;
  });
}
const roughGeo = (w, ratio) => geo(variant(true, Math.min(999, Math.round(w)), 100), ratio * (w - 12) + 12);
// How wide the form is compared with its black squares, which are always 6 units wide.
const widthOf = ({ tl, tr, bl, br }) => { const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / Math.sqrt(Math.sqrt(a.n * b.n)); return 3 * (d(tl, tr) + d(bl, br)) + 12; };

// All ways four similar dark squares can be the page corners, with two more halfway along the long sides.
function pagesFrom(blobs, short, sw, sh) {
  const c = blobs.filter((b) => b.n > (short * 0.008) ** 2 && b.n < (short * 0.07) ** 2).sort((a, b) => b.n - a.n).slice(0, 26), out = [], dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a, b, skip) => { const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, tol = dist(a, b) * 0.1; let best = null, bd = tol; for (const o of c) { if (skip.includes(o) || o.n < Math.min(a.n, b.n) * 0.55 || o.n > Math.max(a.n, b.n) * 1.8) continue; const d = Math.hypot(o.x - x, o.y - y); if (d < bd) { bd = d; best = o; } } return best && [best, bd / tol]; };
  const extra = (a, b, skip) => { const len = dist(a, b), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len; return c.some((o) => { if (skip.includes(o) || o.n < Math.min(a.n, b.n) * 0.7 || o.n > Math.max(a.n, b.n) * 1.5) return false; const t = ((o.x - a.x) * ux + (o.y - a.y) * uy) / len; return t > 0.04 && t < 0.96 && Math.abs((o.x - a.x) * uy - (o.y - a.y) * ux) < len * 0.03; }); }; // another square on the line between two corners
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length && c[i].n < c[j].n * 3.2; j++) for (let k = j + 1; k < c.length && c[i].n < c[k].n * 3.2; k++) for (let l = k + 1; l < c.length && c[i].n < c[l].n * 3.2; l++) {
    const q = [c[i], c[j], c[k], c[l]], cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    q.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)); // clockwise on screen
    const s = q.map((a, n) => dist(a, q[(n + 1) % 4])); if (Math.min(...s) < short * 0.12) continue;
    if (!q.every((a, n) => { const b = q[(n + 1) % 4], d = q[(n + 2) % 4]; return (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x) > 0; })) continue;
    for (const t of [0, 1]) {
      const [tl, tr, br, bl] = [0, 1, 2, 3].map((n) => q[(n + t) % 4]), ratio = (dist(tl, bl) + dist(tr, br)) / (dist(tl, tr) + dist(bl, br)); if (ratio < 0.18 || ratio > 4) continue; // forms can be wide or tall
      const L = mid(tl, bl, q), M = L && mid(tr, br, [...q, L[0]]); if (!M) continue;
      if (extra(tl, bl, [...q, L[0]]) || extra(tr, br, [...q, M[0]]) || (extra(tl, tr, q) && extra(bl, br, q))) continue; // corners of two copies on an uncut paper
      out.push({ bad: L[1] + M[1] + Math.log(c[i].n / Math.min(...q.map((b) => b.n))) * 0.5, ratio, size: Math.max(...['x', 'y'].map((a) => (Math.max(...q.map((p) => p[a])) - Math.min(...q.map((p) => p[a]))) / (a === 'x' ? sw : sh))), found: { tl, tr, bl, br, ml: L[0], mr: M[0] } });
    }
  }
  return out.sort((a, b) => a.bad - b.bad).slice(0, 60);
}
const FINDER = (r, c) => (Math.max(Math.abs(r - 3), Math.abs(c - 3)) === 2 ? 0 : 1);
function readCode(map, at, QR) { // samples the code square by square, since the page position is already known
  for (const n of [25]) {
    const m = QR.size / n, spot = (r, c, dx, dy) => { let v = 0; for (const [a, b] of [[0, 0], [0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]]) v += at(...map(QR.x + (c + 0.5 + a + dx) * m, QR.y + (r + 0.5 + b + dy) * m)); return v / 5; };
    const fit = (dx, dy) => { let a = 0, b = 0, aa = 0, bb = 0, ab = 0, k = 0; for (const [R, C] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) { const v = -spot(R + r, C + c, dx, dy), w = FINDER(r, c); a += v; b += w; aa += v * v; bb += w * w; ab += v * w; k++; } const d = (aa - a * a / k) * (bb - b * b / k); return d > 0 ? (ab - a * b / k) / Math.sqrt(d) : 0; };
    let best = [fit(0, 0), 0, 0]; 
    for (let y = -2.1; y <= 2.11; y += 0.3) for (let x = -0.9; x <= 0.91; x += 0.3) { const f = fit(x, y); if (f > best[0]) best = [f, x, y]; } // a bowed page moves the code up or down
    const [, bx, by] = best; for (const y of [-0.15, 0, 0.15]) for (const x of [-0.15, 0, 0.15]) { const f = fit(bx + x, by + y); if (f > best[0]) best = [f, bx + x, by + y]; }
    if (best[0] < 0.45) continue;
    const v = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => spot(r, c, best[1], best[2]))), g = (r, c) => v[r]?.[c] ?? 1e9;
    for (const amount of [0.6, 0, 1.4, 2.4]) { // undoes the smear between neighbouring squares
      let top = 0; for (const row of v) for (const x of row) top = Math.max(top, x);
      const u = v.map((row, r) => row.map((x, c) => x + amount * (x - [g(r - 1, c), g(r + 1, c), g(r, c - 1), g(r, c + 1)].reduce((t, y) => t + Math.min(y, top), 0) / 4)));
      let dark = 0, light = 0, nd = 0, nl = 0; for (const [R, C] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (FINDER(r, c)) { dark += u[R + r][C + c]; nd++; } else { light += u[R + r][C + c]; nl++; }
      const cut = (dark / nd + light / nl) / 2, w = (n + 8) * 4, d = new Uint8ClampedArray(w * w * 4).fill(255);
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (u[r][c] < cut) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const q = (((r + 4) * 4 + y) * w + (c + 4) * 4 + x) * 4; d[q] = d[q + 1] = d[q + 2] = 0; }
      const qr = globalThis.jsQR(d, w, w, { inversionAttempts: 'dontInvert' }), meta = qr && decodeQR(qr.data); if (meta) return meta;
    }
  }
  return null;
}
// Pages seen in a small copy of the picture, best first.
export function findPages(sm) {
  const short = Math.min(sm.width, sm.height), gray = toGray(sm), at = sampler(gray), out = [];
  for (const p of pagesFrom(darkBlobs(gray, short * 0.12), short, sm.width, sm.height)) {
    const w = widthOf(p.found); if (w < 60 || w > 420) continue; p.wide = [1, 0.88, 1.13].map((k) => w * k).find((u) => { const G = roughGeo(u, p.ratio), map = pageMap(p.found, G); return map && areSquares(at, map, G); });
    if (p.wide && out.push(p) === 5) break;
  }
  return out;
}
// The usual QR reader, but only on the corner where the code is printed. Helps when the page is curved.
function cornerQR(img, map, QR) {
  const a = QR.size * 0.35, b = QR.size * 1.35, p = [[-a, -a], [b, -a], [-a, b], [b, b]].map(([x, y]) => map(QR.x + x, QR.y + y)), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), w = Math.min(img.width, Math.ceil(Math.max(...xs))) - x0, h = Math.min(img.height, Math.ceil(Math.max(...ys))) - y0; if (!(w > 40 && h > 40) || w * h > 1e6) return null;
  const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) d.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x0 + w) * 4), y * w * 4);
  const q = findQR({ data: d, width: w, height: h }, [w > h ? w : h, 160]); return q && decodeQR(q.data);
}
// Reads which quiz a page belongs to from the full picture, k times larger than the small copy.
// forms: the sizes of sheets this device has printed, as [variant, height]. They help when the code is blurry.
export function readPages(img, pages, k, forms = []) {
  const at = sampler(toGray(img)); let seen = null;
  for (const p of pages) {
    const big = Object.fromEntries(Object.entries(p.found).map(([n, o]) => [n, { x: o.x * k, y: o.y * k, n: o.n }])), turned = { tl: big.br, tr: big.bl, bl: big.tr, br: big.tl, ml: big.mr, mr: big.ml };
    const off = (g) => Math.abs(Math.log(p.ratio / ((g.h - 6 - g.M) / (g.w - 6 - g.M)))), near = forms.map(([v, h]) => geo(v, h)).filter((g) => off(g) < 0.35 && Math.abs(Math.log(g.w / p.wide)) < 0.35).sort((a, b) => off(a) - off(b)).slice(0, 5);
    const rough = [roughGeo(p.wide, p.ratio)];
    const settle = (meta, found) => { if (meta.old) return { error: 'old' }; const G = geo(meta.v, meta.h), map = pageMap(found, G); return map && areSquares(at, map, G) && result(meta, map, found, G); }; // the code says exactly how tall the form is
    for (const [read, list] of [[(m, g) => readCode(m, at, g.qr), near], [(m, g) => cornerQR(img, m, g.qr), rough]]) for (const G of list) for (const found of [big, turned]) { const map = pageMap(found, G), meta = map && read(map, G), r = meta && settle(meta, found); if (r) return r; }
    seen ||= { error: 'code', wide: p.size, points: Object.fromEntries(Object.entries(big).map(([n, o]) => [n, [o.x, o.y]])) };
  }
  return seen;
}
export function locateMarks(img, forms) {
  const k = Math.max(1, Math.max(img.width, img.height) / 1280), pages = findPages(k === 1 ? img : shrink(img, k)); return pages.length ? readPages(img, pages, k, forms) : null;
}
export function locate(img, forms = [], sizes = [1500, 1000, 760, 2600, 1250]) {
  const quick = locateMarks(img, forms); if (quick?.map || quick?.error === 'old') return quick;
  const f = sizes.length ? locateQR(img, sizes) : { error: 'noqr' };
  return f.error === 'noqr' && quick ? quick : f;
}
export function locateQR(img, sizes) {
  const qr = findQR(img, sizes);
  if (!qr) return { error: 'noqr' };
  const meta = decodeQR(qr.data);
  if (!meta) return { error: 'otherqr' }; if (meta.old) return { error: 'old' };
  const G = geo(meta.v, meta.h), MARKERS = G.markers, QR = G.qr, MARK = G.M;
  const L = qr.location, P = (p) => [p.x, p.y], q = QR.size;
  const base = [[[QR.x, QR.y], P(L.topLeftCorner)], [[QR.x + q, QR.y], P(L.topRightCorner)], [[QR.x, QR.y + q], P(L.bottomLeftCorner)], [[QR.x + q, QR.y + q], P(L.bottomRightCorner)]];
  const gray = toGray(img);
  const side = Math.hypot(L.topRightCorner.x - L.topLeftCorner.x, L.topRightCorner.y - L.topLeftCorner.y) / q; // px per mm
  const blobs = darkBlobs(gray, side * MARK * 4);
  const found = {}, pairs = [...base];
  let H = solveH(pairs); if (!H) return { error: 'geometry' };
  // Nearest square first; every hit makes the next guess better.
  for (const [k, tol] of [['tr', 8], ['tl', 26], ...(G.h > 120 ? [['mr', 26], ['br', 26], ['ml', 22], ['bl', 22]] : [['mr', 14], ['br', 14], ['ml', 14], ['bl', 14]])]) {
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
  const map = pageMap(found, G); return !map ? { error: 'geometry', meta } : areSquares(sampler(gray), map, G) ? result(meta, map, found, G) : { error: 'corners', meta };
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
  if (blank) return { blank, image: '' };
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, cut = { w: cw, h: ch, g: new Uint8Array(cw * ch) };
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) cut.g[y * cw + x] = g[(y + y0) * w + x + x0];
  return { blank, image: typeof document === 'undefined' ? cut : toPicture(cut) }; // the page turns it into a picture if a worker read it
}

export function toPicture({ g, w, h }) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) { im.data[p] = im.data[p + 1] = im.data[p + 2] = g[i]; im.data[p + 3] = 255; }
  x.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.88);
}
export function readSheet(img, found, fields, hasId) {
  const gray = toGray(img), at = sampler(gray), { map } = found, answers = {};
  for (const f of fields) {
    if (f.kind === 'bubbles') { const r = readRow(f.bubbles, map, at); answers[f.item.i] = { pick: r.pick, flag: r.flag }; const a = f.bubbles[0], z = f.bubbles[f.bubbles.length - 1]; if (r.flag) answers[f.item.i].image = readBox({ x: a.x - 4, y: a.y - 3.9, w: z.x - a.x + 8, h: 7.8 }, map, at).image; }
    else answers[f.item.i] = { lines: f.lines.map((l) => { const b = readBox(l, map, at); return { blank: b.blank, image: b.image, text: null, conf: null }; }) };
  }
  let no = found.meta.no;
  if (hasId && !no) { const d = found.geo.idRows.map((r) => readRow(r, map, at)); no = d.every((x) => x.pick >= 0 && !x.flag) ? d.reduce((n, x) => n * 10 + x.pick, 0) : 0; }
  return { no, answers };
}

// A page that is not lying flat bows in the middle, where there are no black squares. The printed
// circles show by how much: this shifts the middle until the circles line up. fit is how well they do.
export function unbend(img, found, fields, hasId) {
  const at = sampler(toGray(img)), { map, geo: G } = found, all = fields.flatMap((f) => (f.kind === 'bubbles' ? f.bubbles : [])).concat(hasId ? G.idRows.flat() : []); if (!all.length) return { ...found, fit: 1 };
  const step = Math.max(1, Math.floor(all.length / 160)), use = all.filter((_, i) => i % step === 0), dirs = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
  const bow = (X) => Math.sin(Math.PI * Math.min(1, Math.max(0, (X - G.markers.tl[0]) / (G.w - 2 * G.markers.tl[0])))), shift = (a, b) => (X, Y) => map(X, Y + (a + b * (Y - G.h / 2) / (G.h / 2)) * bow(X));
  const score = (m) => { let good = 0; for (const c of use) { let on = 0, off = 0; for (const [x, y] of dirs) { on += at(...m(c.x + x * 2.3, c.y + y * 2.3)); off += at(...m(c.x + x * 3.15, c.y + y * 3.15)); } good += Math.max(-0.1, Math.min(0.25, (off - on) / Math.max(off, 1))); } return good / use.length; };
  const flat = score(map); let best = [flat, 0, 0];
  for (let a = -7; a <= 7.01; a += 0.5) for (const b of [0, -1.5, 1.5]) { const s = score(shift(a, b)); if (s > best[0]) best = [s, a, b]; }
  for (const d of [0.5, 0.25]) for (let again = 0; again < 4; again++) { const [, a, b] = best; for (const [i, j] of [[d, 0], [-d, 0], [0, 2 * d], [0, -2 * d]]) { const s = score(shift(a + i, b + j)); if (s > best[0]) best = [s, a + i, b + j]; } if (best[1] === a && best[2] === b) break; }
  if (best[0] < flat * 1.08 + 0.004) best = [flat, 0, 0]; // flat enough: leave it alone
  return { ...found, map: best[1] || best[2] ? shift(best[1], best[2]) : map, fit: best[0], bowed: [best[1], best[2]] };
}

// Focus check: how much of a black square's edge is crossed within half a millimetre. 1 is sharp, below 0.3 is blurry.
export function sharpness(img, found) {
  const at = sampler(toGray(img)), v = [];
  for (const k of Object.keys(found.points)) {
    const [X, Y] = found.geo.markers[k], row = []; for (let d = -5.5; d <= 5.51; d += 0.125) row.push((at(...found.map(X + d, Y - 1)) + at(...found.map(X + d, Y)) + at(...found.map(X + d, Y + 1))) / 3);
    const span = Math.max(...row) - Math.min(...row); let peak = 0; for (let i = 4; i < row.length; i++) peak = Math.max(peak, Math.abs(row[i] - row[i - 4])); if (span > 25) v.push(peak / span);
  }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
export const dotsPerMm = (found) => { const [a, b] = [found.points.tl, found.points.tr]; return Math.hypot(a[0] - b[0], a[1] - b[1]) / (found.geo.markers.tr[0] - found.geo.markers.tl[0]); };

// The scanned page, straightened and evenly lit, as if it had been put through a scanner.
export function flatten(img, found, w) { const o = flattenPixels(img, found, w), c = document.createElement('canvas'); c.width = o.width; c.height = o.height; c.getContext('2d').putImageData(o, 0, 0); return c; }
export function flattenPixels(img, found, w = Math.round(Math.min(1240, Math.max(900, found.geo.w * 8)))) {
  const h = Math.round(w * found.geo.h / found.geo.w), mm = found.geo.w / w, { data, width, height } = img;
  const out = new ImageData(w, h), o = out.data, S = 8;
  for (let by = 0; by < h; by += S) for (let bx = 0; bx < w; bx += S) {
    const A = found.map(bx * mm, by * mm), B = found.map((bx + S) * mm, by * mm), C = found.map(bx * mm, (by + S) * mm), D = found.map((bx + S) * mm, (by + S) * mm);
    for (let y = by; y < Math.min(h, by + S); y++) for (let X = bx; X < Math.min(w, bx + S); X++) {
      const u = (X - bx + 0.5) / S, v = (y - by + 0.5) / S, px = (A[0] * (1 - u) + B[0] * u) * (1 - v) + (C[0] * (1 - u) + D[0] * u) * v - 0.5, py = (A[1] * (1 - u) + B[1] * u) * (1 - v) + (C[1] * (1 - u) + D[1] * u) * v - 0.5, q = (y * w + X) * 4; o[q + 3] = 255;
      const x0 = Math.floor(px), y0 = Math.floor(py); if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) { o[q] = o[q + 1] = o[q + 2] = 255; continue; }
      const fx = px - x0, fy = py - y0, p = (y0 * width + x0) * 4, r = p + width * 4;
      for (let n = 0; n < 3; n++) o[q + n] = (data[p + n] * (1 - fx) + data[p + 4 + n] * fx) * (1 - fy) + (data[r + n] * (1 - fx) + data[r + 4 + n] * fx) * fy;
    }
  }
  const nx = 14, ny = 20, white = []; // paper brightness in each patch, per colour
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = [[], [], []]; for (let y = Math.floor(j * h / ny); y < (j + 1) * h / ny; y += 5) for (let X = Math.floor(i * w / nx); X < (i + 1) * w / nx; X += 5) for (let n = 0; n < 3; n++) v[n].push(o[(y * w + X) * 4 + n]); white.push(v.map((l) => { l.sort((a, b) => a - b); return Math.max(40, l[Math.floor(l.length * 0.75)]); })); }
  for (let y = 0; y < h; y++) {
    const b = Math.max(0, Math.min(ny - 1, (y + 0.5) * ny / h - 0.5)), j = Math.floor(b), j1 = Math.min(ny - 1, j + 1), fy = b - j;
    for (let X = 0; X < w; X++) {
      const a = Math.max(0, Math.min(nx - 1, (X + 0.5) * nx / w - 0.5)), i = Math.floor(a), i1 = Math.min(nx - 1, i + 1), fx = a - i, q = (y * w + X) * 4;
      for (let n = 0; n < 3; n++) o[q + n] = o[q + n] * 246 / ((white[j * nx + i][n] * (1 - fx) + white[j * nx + i1][n] * fx) * (1 - fy) + (white[j1 * nx + i][n] * (1 - fx) + white[j1 * nx + i1][n] * fx) * fy);
    }
  }
  return out;
}
