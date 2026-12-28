// Answer-sheet geometry. Everything is in millimetres, and the same numbers
// are used to draw the sheet and to find the answers in a photo.
//
// One copy of a sheet is a "form". Its variant is written in its QR code, for example WB287:
//   W full width or H half width, B blank (students shade their ID) or N with the name printed, and the most height it may use.
// The variant and the quiz decide everything else, so a printed sheet can still be read after the print settings change.
import qrcode from '../vendor/qrcode.mjs';

export const PAPERS = {
  a4: { name: 'A4 (210 × 297 mm)', w: 210, h: 297 },
  letter: { name: 'Short bond / Letter (8.5 × 11 in)', w: 215.9, h: 279.4 },
  long: { name: 'Long bond (8.5 × 13 in)', w: 215.9, h: 330.2 },
  legal: { name: 'Legal (8.5 × 14 in)', w: 215.9, h: 355.6 },
};
export const BUBBLE_R = 2.3;
const PITCH = 6.6, EDGE = 5, ID_STEP = 6.4;
export const ID_DIGITS = 5;

// Where the fixed parts of a form are, from its variant and height.
export function geo(v, h) {
  const half = v[0] === 'H', w = half ? 100 : 200, M = half ? 5.5 : 7, c = 3 + M / 2, size = half ? 17 : 20;
  return {
    v, w, h, M, half, left: M + 5, right: w - M - 5,
    markers: { tl: [c, c], tr: [w - c, c], ml: [c, h / 2], mr: [w - c, h / 2], bl: [c, h - c], br: [w - c, h - c] },
    qr: { x: w - 7 - M - size, y: 3.5, size },
    idRows: Array.from({ length: ID_DIGITS }, (_, r) => Array.from({ length: 10 }, (_, d) => ({ label: String(d), x: (half ? 24 : 122) + d * PITCH, y: (half ? 33 : 30.5) + r * ID_STEP }))),
  };
}
const topOf = (v) => (v[0] === 'H' ? (v[1] === 'B' ? 66 : 29.5) : (v[1] === 'B' ? 61.5 : 34));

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
export const encodeQR = (quiz, v, h, page, classId, no) => ['MK2', quiz.id, page, classId || '0', no || 0, structureCode(quiz), v, h].join(':');
export function decodeQR(text) {
  const p = String(text).split(':'); if (p[0] === 'MK1') return { old: true };
  return p[0] === 'MK2' && p.length === 8 && /^[WH][BN]\d+$/.test(p[6]) && +p[7] > 0 ? { quizId: p[1], page: +p[2], classId: p[3], no: +p[4], code: p[5], v: p[6], h: +p[7] } : null;
}

// Places the items. Returns one entry per part { fields, heads, h }, or null when the space is too small for even one row.
export function layoutForm(quiz, v) {
  const g = geo(v, 100), LEFT = g.left, RIGHT = g.right, TOP = topOf(v), BOTTOM = +v.slice(2) - 4, parts = [];
  let part, y; const newPart = () => { part = { fields: [], heads: [], h: 0 }; parts.push(part); y = TOP; }; newPart();
  const items = flatten(quiz);
  for (const [si, s] of quiz.sections.entries()) {
    const list = items.filter((it) => it.si === si); if (!list.length) continue;
    const written = isWritten(s.type), lineCount = s.type === 'word' ? 1 : g.half ? 3 : 2, rowH = written ? lineCount * 11.5 + 1.8 : 6.6, n = s.type === 'tf' ? 2 : s.choices;
    const most = s.type === 'word' ? (g.half ? 1 : 2) : s.type === 'sentence' ? 1 : Math.floor((RIGHT - LEFT + 3) / (9 + n * PITCH + 3)), cols = Math.min(most, list.length), colW = (RIGHT - LEFT) / most;
    if (TOP + 6 + rowH > BOTTOM) return null;
    for (let at = 0; at < list.length;) {
      if (y + 6 + rowH > BOTTOM) newPart();
      part.heads.push({ y: y + 3, text: TYPES[s.type].name + (at ? ' (continued)' : ''), hint: `${TYPES[s.type].hint} ${s.points} point${s.points === 1 ? '' : 's'} each.`, short: `${s.points} pt${s.points === 1 ? '' : 's'} each` }); y += 5.6;
      const rows = Math.min(Math.floor((BOTTOM - y) / rowH), Math.ceil((list.length - at) / cols)), chunk = list.slice(at, at + rows * cols);
      chunk.forEach((it, k) => {
        const c = written ? k % cols : Math.floor(k / rows), r = written ? Math.floor(k / cols) : k % rows, x = LEFT + c * colW, ry = y + r * rowH;
        if (!written) part.fields.push({ item: it, kind: 'bubbles', nx: x + 6, ny: ry + rowH / 2, bubbles: labels(it).map((l, b) => ({ label: l, x: x + 11 + b * PITCH, y: ry + rowH / 2 })) });
        else { const w = colW - 8 - (most > 1 ? 3 : 0); part.fields.push({ item: it, kind: 'box', nx: x + 6, ny: ry + 6.7, lines: Array.from({ length: lineCount }, (_, l) => ({ x: x + 8, y: ry + 1 + l * 11.5, w, h: 11.5 })) }); }
      });
      y += rows * rowH + 1.6; at += chunk.length; part.h = y;
    }
  }
  for (const p of parts) p.h = Math.min(+v.slice(2), Math.max(g.half ? 45 : 50, Math.ceil((p.h + 1.4) / 5) * 5)); // only as tall as the items need
  return parts;
}

// Chooses how to fit this many copies on the paper: one or two across. Returns { v, cols, rows, parts } or null.
export function arrange(quiz, paper, copies, named) {
  const P = PAPERS[paper] || PAPERS.a4; let best = null;
  for (const cols of copies === 1 ? [1] : [1, 2]) {
    const rows = Math.ceil(copies / cols), v = (cols === 2 ? 'H' : 'W') + (named ? 'N' : 'B') + Math.floor((P.h - 2 * EDGE) / rows), parts = layoutForm(quiz, v);
    if (parts && (!best || parts.length < best.parts)) best = { v, cols, rows, parts: parts.length };
  }
  return best;
}
export function mostCopies(quiz, paper, named, parts = 1) { let n = 0; for (let k = 1; k <= 20; k++) { const a = arrange(quiz, paper, k, named); if (a && a.parts <= parts) n = k; } return n; }

// Draws one copy: every part as { ops, fields, geo, hasId }.
export function buildForms(quiz, v, { classId = '0', className = '', student = null } = {}) {
  const parts = layoutForm(quiz, v);
  return parts.map(({ fields, heads, h }, p) => {
    const g = geo(v, h), { half, left, right, qr, M } = g, ops = [], blank = v[1] === 'B';
    const rect = (x, y, w, h, o) => ops.push({ op: 'rect', x, y, w, h, ...o }), text = (x, y, s, size, o = {}) => ops.push({ op: 'text', x, y, s: String(s), size, g: 0, ...o }), line = (x, y, x2) => rect(x, y, x2 - x, 0.25, { fill: 0.4 });
    const bubble = (b) => { ops.push({ op: 'circle', x: b.x, y: b.y, r: BUBBLE_R, stroke: 0.45, lw: 0.25 }); text(b.x, b.y + 0.95, b.label, 2.7, { align: 'center', g: 0.62 }); };
    for (const [x, y] of Object.values(g.markers)) rect(x - M / 2, y - M / 2, M, M, { fill: 0 });
    const q = qrcode(2, 'M'); q.addData(encodeQR(quiz, v, h, p + 1, classId, student?.no), 'Alphanumeric'); q.make();
    const n = q.getModuleCount(), m = qr.size / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (!q.isDark(r, c)) continue; let e = c; while (e + 1 < n && q.isDark(r, e + 1)) e++; rect(qr.x + c * m, qr.y + r * m, (e - c + 1) * m, m, { fill: 0 }); c = e; }
    const about = `${totalPoints(quiz)} points${parts.length > 1 ? ` · Part ${p + 1} of ${parts.length}` : ''}${student?.id ? ` · markAhan+ ID ${student.id}` : ''}`, title = quiz.title || 'Untitled quiz';
    const put = (label, x, y, at, to, value, size, most) => { text(x, y, label, half ? 2.8 : 3.2); if (value) text(at, y, clip(value, most), size, { bold: label === 'Name' }); else line(at, y + 0.6, to); };
    if (half) {
      text(left, 8.5, clip(title, 27), 3.8, { bold: true }); text(left, 12.6, about, 2.5, { g: 0.3 });
      put('Name', left, 19.2, 20, qr.x - 2, student?.name, 3.3, 28); put('Section', left, 25.8, 22, 56, className, 3, 20); put('Date', 58, 25.8, 65, right);
      if (blank) { text(left, 34, 'ID no.', 2.8, { bold: true }); text(left, 63, 'Shade one circle in each row. No ID? Class number 7 is 00007.', 2.4, { g: 0.3 }); }
    } else {
      text(left, 10, clip(title, 50), 5, { bold: true }); text(left, 15, about, 3, { g: 0.3 });
      const end = blank ? 112 : qr.x - 4; put('Name', left, 25, 25, end, student?.name, 4, blank ? 38 : 58);
      if (blank) { put('Section', left, 33.5, 27, end, className, 3.6, 38); put('Date', left, 42, 25, end); text(left, 51, 'Shade your markAhan+ ID number, one circle in each row.', 3, { bold: true }); text(left, 55.5, 'No ID? Shade your class number. Number 7 is 00007.', 2.8, { g: 0.3 }); } else { put('Section', left, 31, 27, 104, className, 3.6, 36); put('Date', 110, 31, 120, end); }
    }
    if (blank) g.idRows.forEach((row) => row.forEach(bubble));
    line(left, topOf(v) - 1.6, right);
    for (const t of heads) { text(left, t.y, t.text, 3.3, { bold: true }); if (half) text(right, t.y, t.short, 2.6, { g: 0.3, align: 'right' }); else text(left + 48, t.y, t.hint, 2.8, { g: 0.3 }); }
    for (const f of fields) { text(f.nx, f.ny + 1.15, f.item.n + '.', 3.2, { align: 'right', bold: true }); if (f.kind === 'bubbles') f.bubbles.forEach(bubble); else f.lines.forEach((l) => rect(l.x, l.y, l.w, l.h, { stroke: 0.45, lw: 0.25 })); }
    return { ops, fields, geo: g, w: g.w, h, hasId: blank };
  });
}
// Puts forms on paper, with dashed lines to cut along.
export function onPaper(forms, paper, cols, rows) {
  const P = PAPERS[paper] || PAPERS.a4, out = [];
  for (let at = 0; at < forms.length; at += cols * rows) {
    const cell = forms.slice(at, at + cols * rows), w = cell[0].w, h = Math.max(...cell.map((f) => f.h)), x0 = (P.w - cols * w) / 2, ops = [], used = Math.ceil(cell.length / cols);
    cell.forEach((f, i) => { const dx = x0 + (i % cols) * w, dy = EDGE + Math.floor(i / cols) * h; for (const o of f.ops) ops.push({ ...o, x: o.x + dx, y: o.y + dy }); });
    const dash = (x, y, across, len) => { for (let d = 0; d < len; d += 4) ops.push({ op: 'rect', x: across ? x + d : x, y: across ? y : y + d, w: across ? 2 : 0.2, h: across ? 0.2 : 2, fill: 0.6 }); };
    for (let r = 1; r <= used; r++) if (EDGE + r * h < P.h - EDGE - 3) dash(4, EDGE + r * h, true, P.w - 8);
    if (cols === 2) dash(P.w / 2, EDGE, false, used * h);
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
