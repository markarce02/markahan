// Answer-sheet geometry. Everything is in millimetres, and the same numbers
// are used to draw the sheet and to find the answers in a photo.
//
// One copy of a sheet is a "form", always taller than it is wide. Its variant is written in its QR code, for example B1281843:
//   B blank (students shade their ID) or N with the name printed, its width (128), the most height it may use (184), and how far apart the rows are (3).
// Forms are designed at that size, then enlarged or reduced to fill their share of the paper. Only the proportions matter when scanning.
// The variant and the quiz decide everything else, so a printed sheet can still be read after the print settings change.
import qrcode from '../vendor/qrcode.mjs';

export const PAPERS = {
  a4: { name: 'A4 (210 × 297 mm)', w: 210, h: 297 },
  letter: { name: 'Short bond / Letter (8.5 × 11 in)', w: 215.9, h: 279.4 },
  long: { name: 'Long bond (8.5 × 13 in)', w: 215.9, h: 330.2 },
  legal: { name: 'Legal (8.5 × 14 in)', w: 215.9, h: 355.6 },
};
export const BUBBLE_R = 2.3;
const PITCH = 6.6, EDGE = 5, ID_STEP = 5.9, TOP = 34, MARK = 6;
export const ID_DIGITS = 5;
const read = (v) => (/^[BN]\d{7}$/.test(v) ? { blank: v[0] === 'B', w: +v.slice(1, 4), max: +v.slice(4, 7), k: 1 + v[7] / 10 } : null);
export const variant = (blank, w, max, k = 0) => (blank ? 'B' : 'N') + String(w).padStart(3, '0') + String(max).padStart(3, '0') + k;

// Where the fixed parts of a form are, from its variant and height.
export function geo(v, h) {
  const { w, k } = read(v), c = 3 + MARK / 2, left = 11, right = w - 11, idLeft = right - 34;
  return {
    v, w, h, M: MARK, left, right, idLeft, idBottom: TOP + 22.9 + 9 * ID_STEP * k,
    markers: { tl: [c, c], tr: [w - c, c], ml: [c, h / 2], mr: [w - c, h / 2], bl: [c, h - c], br: [w - c, h - c] },
    qr: { x: w - 31, y: 4, size: 18 },
    idRows: Array.from({ length: ID_DIGITS }, (_, i) => Array.from({ length: 10 }, (_, d) => ({ label: String(d), x: idLeft + 4.2 + i * 6.4, y: TOP + 15.5 + d * ID_STEP * k }))), // one column for each digit
  };
}

export const TYPES = {
  mc: { name: 'Multiple choice', hint: 'Shade the circle of the correct answer.' },
  tf: { name: 'True or false', hint: 'Shade T for true or F for false.' },
  word: { name: 'Word answer', hint: 'Print your answer inside the box.' },
  sentence: { name: 'Short sentence', hint: 'Print your answer inside the lines. Start on the first line.' },
};
export const isWritten = (t) => t === 'word' || t === 'sentence';

export function flatten(quiz) {
  const items = [];
  quiz.sections.forEach((s, si) => s.items.forEach((it, ii) =>
    items.push({ i: items.length, n: items.length + 1, type: s.type, choices: s.type === 'tf' ? 2 : s.choices, points: s.points, key: it.key, si, ii })));
  return items;
}
export const totalPoints = (quiz) => flatten(quiz).reduce((a, it) => a + it.points, 0);
export const labels = (it) => (it.type === 'tf' ? ['T', 'F'] : 'ABCDE'.slice(0, it.choices).split(''));

// Two characters that change whenever the printed structure changes, so an old
// printout is refused instead of being graded against the wrong positions.
export function structureCode(quiz) {
  let h = 7;
  for (const c of quiz.sections.map((s) => `${s.type}${s.type === 'mc' ? s.choices : ''}x${s.items.length}`).join()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 1296).toString(36).toUpperCase().padStart(2, '0');
}
export const encodeQR = (quiz, v, h, page, classId, no) => ['MK4', quiz.id, page, classId || '0', no || 0, structureCode(quiz), v, h].join(':');
export function decodeQR(text) {
  const p = String(text).split(':'); if (/^MK[1-3]$/.test(p[0])) return { old: true };
  return p[0] === 'MK4' && p.length === 8 && read(p[6]) && +p[7] > 0 ? { quizId: p[1], page: +p[2], classId: p[3], no: +p[4], code: p[5], v: p[6], h: +p[7] } : null;
}

// Places the items, with at most cap columns of circles. Returns one entry per part { fields, heads, h }, or null when the space is too small for even one row.
// Beside the ID grid the items get a narrower space, and below it the whole width. A section that fits to the right of the one before it goes there.
const natural = (n) => 16.3 + (n - 1) * PITCH;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
function place(quiz, items, v, cap) {
  const { blank, w, max, k } = read(v), g = geo(v, max), L = g.left, R = g.right, BOTTOM = max - 4, parts = [], secs = quiz.sections.map((s, si) => [si, s]).filter(([, s]) => s.items.length);
  if (blank && g.idBottom > BOTTOM) return null;
  let part, y, lane; const newPart = () => { part = { fields: [], heads: [], h: blank ? g.idBottom : 0 }; parts.push(part); y = TOP; lane = null; }; newPart();
  for (const [at0, [si, s]] of secs.entries()) {
    const list = items.filter((it) => it.si === si), written = isWritten(s.type), lineCount = s.type === 'word' ? 1 : w < 130 ? 3 : 2, rowH = written ? lineCount * 11.5 + 1.8 + (k - 1) * 8 : 6.45 * k, nat = written ? (s.type === 'word' ? 56 : 71) : natural(s.type === 'tf' ? 2 : s.choices), limit = s.type === 'sentence' ? 1 : written ? 2 : cap, more = at0 < secs.length - 1;
    const put = (chunk, x0, y0, right, cols, rows, colW, first) => { // one block of items, with its heading
      if (first) { part.heads.push({ x: x0, y: y0 + 3, right, text: (secs.length > 1 ? ROMAN[si] + '. ' : '') + TYPES[s.type].name + (first > 1 ? ' (continued)' : ''), hint: right - x0 > 118 ? `${TYPES[s.type].hint} ${s.points} point${s.points === 1 ? '' : 's'} each.` : `${s.points} pt${s.points === 1 ? '' : 's'}${right - x0 > 48 ? ' each' : ''}` }); y0 += 5.6; }
      chunk.forEach((it, i) => {
        const c = written ? i % cols : Math.floor(i / rows), r = written ? Math.floor(i / cols) : i % rows, x = x0 + c * colW, ry = y0 + r * rowH;
        if (!written) part.fields.push({ item: it, kind: 'bubbles', nx: x + 6, ny: ry + rowH / 2, bubbles: labels(it).map((l, b) => ({ label: l, x: x + 11 + b * PITCH, y: ry + rowH / 2 })) });
        else part.fields.push({ item: it, kind: 'box', nx: x + 6, ny: ry + 6.7, lines: Array.from({ length: lineCount }, (_, l) => ({ x: x + 8, y: ry + 1 + l * 11.5, w: colW - 11, h: 11.5 })) });
      });
      return y0 + rows * rowH;
    };
    if (lane) {
      const cols = Math.min(limit, list.length, Math.floor((lane.right - lane.x + 3) / nat)), rows = Math.ceil(list.length / cols);
      if (cols > 0 && lane.y + 5.6 + rows * rowH <= lane.end) {
        const colW = written || !more ? Math.min((lane.right - lane.x + 3) / cols, written ? 999 : nat * 1.3) : Math.max(nat, 40 / cols), low = put(list, lane.x, lane.y, written ? lane.right : Math.min(lane.right, lane.x + cols * colW - 3), cols, rows, colW, 1) + 2;
        y = Math.max(y, low); part.h = Math.max(part.h, y); lane.x += cols * colW; continue;
      }
      lane = null;
    }
    let headIn = null;
    for (let at = 0; at < list.length;) {
      const beside = blank && y < g.idBottom - 0.01, right = beside ? g.idLeft - 3 : R, end = beside ? g.idBottom - 1 : BOTTOM, gap = headIn === part ? 0 : 5.6, left = list.length - at;
      const most = Math.min(Math.floor((right - L + 3) / nat), limit), rowsFit = Math.floor((end - y - gap + 0.01) / rowH);
      if (most < 1 || rowsFit < 1) { if (beside) { y = g.idBottom; continue; } if (most < 1 || !part.fields.length) return null; newPart(); continue; }
      const cols = beside && !written ? Math.min(most, Math.ceil(left / rowsFit)) : Math.min(most, left), rows = Math.min(rowsFit, Math.ceil(left / cols)), chunk = list.slice(at, at + rows * cols), done = at + chunk.length === list.length;
      const colW = written ? (right - L + 3) / most : done && more ? Math.max(nat, 40 / cols) : Math.min((right - L + 3) / cols, nat * 1.5), top = y;
      y = put(chunk, L, y, done && more && !written ? Math.min(right, L + cols * colW - 3) : right, cols, rows, colW, gap ? (at ? 2 : 1) : 0); headIn = part; at += chunk.length;
      if (!done) { if (beside) y = g.idBottom; } else { y += 2; if (!written) lane = { x: L + cols * colW, y: top, right, end }; }
      part.h = Math.max(part.h, y);
    }
  }
  const need = Math.max(...parts.map((p) => p.h)) + 2, h = Math.max(need, Math.min(max, Math.ceil(w * 1.08))); // a little taller than wide, even with a few items
  for (const p of parts) p.h = h > max * 0.9 ? max : Math.ceil(h); // nearly full: use all of the space
  return parts;
}
// Tries different numbers of columns and keeps the layout with the fewest parts, then the shortest one.
function tightest(quiz, items, v) {
  const full = Math.max(1, ...quiz.sections.filter((s) => !isWritten(s.type)).map((s) => Math.floor((read(v).w - 19) / natural(s.type === 'tf' ? 2 : s.choices)))); let best = null;
  for (let cap = 1; cap <= full; cap++) { const p = place(quiz, items, v, cap); if (p && (!best || p.length < best.length || (p.length === best.length && p[0].h < best[0].h))) best = p; }
  return best;
}
export const layoutForm = (quiz, v) => (read(v) ? tightest(quiz, flatten(quiz), v) : null);

// Ways to divide the paper into this many equal copies that are taller than wide, best first. land: the paper is turned sideways, so that halves stay upright.
function grids(paper, copies) {
  const P = PAPERS[paper] || PAPERS.a4, out = [];
  for (const land of [false, true]) for (let cols = 1; cols <= copies; cols++) {
    const rows = Math.ceil(copies / cols), w = ((land ? P.h : P.w) - 2 * EDGE) / cols, h = ((land ? P.w : P.h) - 2 * EDGE) / rows, shape = h / w; if (shape < 1 || shape > 2.6) continue;
    out.push({ cols, rows, land, w, h, extra: cols * rows - copies, off: Math.abs(Math.log(shape / 1.41)) });
  }
  return out.sort((a, b) => a.extra - b.extra || a.off - b.off);
}
const BIGGEST = 1.6, LEAST = 92; // most a form is enlarged, and the narrowest form
const smallest = (quiz) => (quiz.sections.some((s) => isWritten(s.type) && s.items.length) ? 0.85 : 0.75), zoom = (cw, w) => Math.min(BIGGEST, cw / w), at = (g, named, w, k) => variant(!named, w, Math.min(999, Math.floor(g.h / zoom(g.w, w))), k);
// How much of a form is used by the items, the ID grid and the heading, from 0 to 1.
const used = (quiz, items, v, parts) => { const { blank, w } = read(v), area = items.reduce((t, it) => t + (it.type === 'word' ? 56 * 13.3 : it.type === 'sentence' ? 78 * 25 : natural(labels(it).length) * 6.45), 0); return Math.min(1, (area + parts.length * (34 * w + (blank ? 36 * 76 : 0))) / (parts.length * w * parts[0].h)); };
const known = new Map();
// Chooses how to fit this many copies on the paper with the least empty space. Returns { v, cols, rows, land, parts, size } or null.
export function arrange(quiz, paper, copies, named) {
  const key = [quiz.sections.map((s) => `${s.type}${s.choices}x${s.items.length}`), paper, copies, !!named].join('|'); if (known.has(key)) return known.get(key);
  const items = flatten(quiz); let best = null;
  for (const g of grids(paper, copies)) {
    if (best && g.extra > best.g.extra && best.parts === 1) break;
    for (let w = LEAST; w <= g.w / smallest(quiz) + 0.5; w += w < 130 ? 2 : 4) {
      const v = at(g, named, w, 0), p = tightest(quiz, items, v); if (!p) continue;
      const size = zoom(g.w, w), score = used(quiz, items, v, p) + 0.35 * Math.min(size, 1.2) - 0.15 * g.off - p.length * 9; if (!best || score > best.score) best = { g, w, v, size, score, parts: p.length };
    }
  }
  let out = null;
  if (best) {
    const { g, w, size, parts } = best; let v = best.v;
    for (let k = 4; k > 0; k--) { const u = at(g, named, w, k), p = tightest(quiz, items, u); if (p && p.length === parts) { v = u; break; } } // spreads the rows over the space that is left
    out = { v, cols: g.cols, rows: g.rows, land: g.land, parts, size };
  }
  if (known.size > 200) known.clear(); known.set(key, out); return out;
}
// The most copies that keep each student on one part. comfortable: without shrinking the sheet much.
export function mostCopies(quiz, paper, named, comfortable) {
  const items = flatten(quiz), fits = (n) => grids(paper, n).some((g) => { if (g.extra) return false; const w = Math.floor(g.w / (comfortable ? 0.92 : smallest(quiz))); return w >= LEAST && tightest(quiz, items, at(g, named, w, 0))?.length === 1; });
  for (const n of comfortable ? [8, 6, 4, 3, 2] : Array.from({ length: 20 }, (_, i) => 20 - i)) if (fits(n)) return n;
  return comfortable ? 1 : 0;
}

// Draws one copy: every part as { ops, fields, geo, hasId }.
export function buildForms(quiz, v, { classId = '0', className = '', student = null } = {}) {
  const parts = layoutForm(quiz, v);
  return parts.map(({ fields, heads, h }, p) => {
    const g = geo(v, h), { left, right, qr, M, w } = g, ops = [], blank = v[0] === 'B';
    const rect = (x, y, w, h, o) => ops.push({ op: 'rect', x, y, w, h, ...o }), text = (x, y, s, size, o = {}) => ops.push({ op: 'text', x, y, s: String(s), size, g: 0, ...o }), frame = (x, y, w, h) => rect(x, y, w, h, { stroke: 0.35, lw: 0.3 });
    const fit = (x, y, s, size, least, room, o) => { const z = Math.max(least, Math.min(size, room / (s.length * 0.57))); text(x, y, clip(s, Math.floor(room / z / 0.55)), z, o); }; // long names are printed smaller
    const bubble = (b) => { ops.push({ op: 'circle', x: b.x, y: b.y, r: BUBBLE_R, stroke: 0.45, lw: 0.25 }); text(b.x, b.y + 0.95, b.label, 2.7, { align: 'center', g: 0.62 }); };
    for (const [x, y] of Object.values(g.markers)) rect(x - M / 2, y - M / 2, M, M, { fill: 0 });
    const q = qrcode(2, 'M'); q.addData(encodeQR(quiz, v, h, p + 1, classId, student?.no), 'Alphanumeric'); q.make();
    const n = q.getModuleCount(), m = qr.size / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (!q.isDark(r, c)) continue; let e = c; while (e + 1 < n && q.isDark(r, e + 1)) e++; rect(qr.x + c * m, qr.y + r * m, (e - c + 1) * m, m, { fill: 0 }); c = e; }
    const about = `${totalPoints(quiz)} points${parts.length > 1 ? ` · Part ${p + 1} of ${parts.length}` : ''}${student?.id ? ` · markAhan+ ID ${student.id}` : ''}`, room = qr.x - 3 - left;
    fit(left, 8.6, quiz.title || 'Untitled quiz', 4, 2.9, room, { bold: true }); text(left, 12.4, about, 2.5, { g: 0.3 });
    const box = (label, x, y, w, h, value, size) => { frame(x, y, w, h); text(x + 1.2, y + 2.5, label, 2, { g: 0.35 }); if (value) fit(x + 1.8, y + h - 1.8, value, size, 2.3, w - 3, { bold: label === 'Name' }); };
    box('Name', left, 14, room, 8.6, student?.name, 3.5);
    const all = right - left, s1 = all * 0.42, s2 = all * 0.32; box('Section', left, 24, s1, 7.6, className, 3.2); box('Date', left + s1 + 1.5, 24, s2 - 1.5, 7.6); box('Score', left + s1 + s2 + 1.5, 24, all - s1 - s2 - 1.5, 7.6);
    if (blank) {
      const x = g.idLeft, last = g.idRows[0][9].y + 3.5; text(x, TOP + 3, 'markAhan+ ID', 3, { bold: true }); for (let i = 0; i < ID_DIGITS; i++) frame(x + 1 + i * 6.4, TOP + 4.4, 6.4, 7);
      rect(x, TOP + 4.4, 34, last - TOP - 4.4, { stroke: 0.6, lw: 0.2 }); text(x, last + 2.7, 'No ID? Class no. 7 is 00007.', 2.3, { g: 0.3 }); g.idRows.forEach((row) => row.forEach(bubble));
    }
    for (const t of heads) { text(t.x, t.y, t.text, 3.2, { bold: true }); text(t.right, t.y, t.hint, 2.4, { g: 0.3, align: 'right' }); }
    for (const f of fields) { text(f.nx, f.ny + 1.15, f.item.n + '.', 3.2, { align: 'right', bold: true }); if (f.kind === 'bubbles') f.bubbles.forEach(bubble); else f.lines.forEach((l) => rect(l.x, l.y, l.w, l.h, { stroke: 0.45, lw: 0.25 })); }
    return { ops, fields, geo: g, w, h, hasId: blank };
  });
}
// Puts forms on paper, each in its share of the width, with dashed lines to cut along.
export function onPaper(forms, paper, { cols, rows, land }) {
  const S = PAPERS[paper] || PAPERS.a4, P = land ? { w: S.h, h: S.w } : S, out = [], cw = (P.w - 2 * EDGE) / cols;
  for (let at = 0; at < forms.length; at += cols * rows) {
    const cell = forms.slice(at, at + cols * rows), z = zoom(cw, cell[0].w), side = (cw - cell[0].w * z) / 2, h = Math.max(...cell.map((f) => f.h)) * z, ops = [], used = Math.ceil(cell.length / cols);
    cell.forEach((f, i) => { const dx = EDGE + (i % cols) * cw + side, dy = EDGE + Math.floor(i / cols) * h; for (const o of f.ops) { const c = { ...o, x: o.x * z + dx, y: o.y * z + dy }; for (const n of ['w', 'h', 'r', 'size', 'lw']) if (c[n] !== undefined) c[n] *= z; ops.push(c); } });
    const dash = (x, y, across, len) => { for (let d = 0; d < len; d += 4) ops.push({ op: 'rect', x: across ? x + d : x, y: across ? y : y + d, w: across ? 2 : 0.2, h: across ? 0.2 : 2, fill: 0.6 }); };
    for (let r = 1; r <= used; r++) if (EDGE + r * h < P.h - EDGE - 3) dash(4, EDGE + r * h, true, P.w - 8);
    for (let c = 1; c < cols; c++) dash(EDGE + c * cw, EDGE, false, used * h);
    out.push({ w: P.w, h: P.h, ops });
  }
  return out;
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function toSVG(page) {
  const g = (v) => { const h = Math.round(v * 255); return `rgb(${h},${h},${h})`; };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const st = (o) => (o.fill !== undefined ? `fill="${g(o.fill)}"` : `fill="none" stroke="${g(o.stroke)}" stroke-width="${o.lw}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${page.w} ${page.h}" width="${page.w * 8}" height="${page.h * 8}"><rect width="${page.w}" height="${page.h}" fill="#fff"/>${page.ops.map((o) => {
    if (o.op === 'rect') return `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" ${st(o)}/>`;
    if (o.op === 'circle') return `<circle cx="${o.x}" cy="${o.y}" r="${o.r}" ${st(o)}/>`;
    return `<text x="${o.x}" y="${o.y}" font-family="Helvetica,Arial,sans-serif" font-size="${o.size}" ${o.bold ? 'font-weight="700"' : ''} fill="${g(o.g)}" text-anchor="${{ center: 'middle', right: 'end' }[o.align] || 'start'}">${esc(o.s)}</text>`;
  }).join('')}</svg>`;
}

// Small PDF writer: enough for rectangles, circles and Helvetica text.
export function toPDF(pages) {
  const K = 72 / 25.4, f = (v) => (+v).toFixed(3);
  const ctx = document.createElement('canvas').getContext('2d');
  const width = (o) => { ctx.font = `${o.bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`; return ctx.measureText(o.s).width / 100 * o.size; };
  const special = { '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '€': 0x80 };
  const str = (s) => [...s].map((c) => { const k = special[c] || c.charCodeAt(0); return k > 255 || c.length > 1 ? '?' : c === '(' || c === ')' || c === '\\' ? '\\' + c : String.fromCharCode(k); }).join('');
  const content = (p) => { const H = p.h; return p.ops.map((o) => {
    if (o.op === 'rect') return `${o.fill !== undefined ? o.fill + ' g' : `${o.stroke} G ${o.lw} w`} ${f(o.x)} ${f(H - o.y - o.h)} ${f(o.w)} ${f(o.h)} re ${o.fill !== undefined ? 'f' : 'S'}`;
    if (o.op === 'circle') {
      const c = o.r * 0.5523, x = o.x, y = H - o.y, r = o.r;
      return `${o.stroke} G ${o.lw} w ${f(x + r)} ${f(y)} m ${f(x + r)} ${f(y + c)} ${f(x + c)} ${f(y + r)} ${f(x)} ${f(y + r)} c ${f(x - c)} ${f(y + r)} ${f(x - r)} ${f(y + c)} ${f(x - r)} ${f(y)} c ${f(x - r)} ${f(y - c)} ${f(x - c)} ${f(y - r)} ${f(x)} ${f(y - r)} c ${f(x + c)} ${f(y - r)} ${f(x + r)} ${f(y - c)} ${f(x + r)} ${f(y)} c s`;
    }
    const dx = o.align === 'center' ? width(o) / 2 : o.align === 'right' ? width(o) : 0;
    return `BT ${o.g} g /F${o.bold ? 2 : 1} ${o.size} Tf ${f(o.x - dx)} ${f(H - o.y)} Td (${str(o.s)}) Tj ET`;
  }).join('\n'); };
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'];
  pages.forEach((p, i) => {
    const s = `${f(K)} 0 0 ${f(K)} 0 0 cm\n${content(p)}`;
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(p.w * K)} ${f(p.h * K)}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
}
