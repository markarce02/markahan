// Answer-sheet geometry. Everything is in millimetres on A4, and the same
// numbers are used to draw the sheet and to find the answers in a photo.
import qrcode from '../vendor/qrcode.mjs';

export const PAGE = { w: 210, h: 297 };
export const MARK = 8; // side of the black squares
export const MARKERS = {
  tl: [13, 13], tr: [197, 13], ml: [13, 148.5], mr: [197, 148.5], bl: [13, 284], br: [197, 284],
};
export const QR = { x: 166, y: 10, size: 22 };
export const BUBBLE_R = 2.3;
const LEFT = 21, RIGHT = 189, TOP = 55, BOTTOM = 276, PITCH = 6.6;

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
export const encodeQR = (quiz, page, classId, no) => ['MK1', quiz.id, page, classId || '0', no || 0, structureCode(quiz)].join(':');
export function decodeQR(text) {
  const p = String(text).split(':');
  return p[0] === 'MK1' && p.length === 6 ? { quizId: p[1], page: +p[2], classId: p[3], no: +p[4], code: p[5] } : null;
}

export function layoutFields(quiz) {
  const pages = [[]], heads = [[]];
  let y = TOP;
  const newPage = () => { pages.push([]); heads.push([]); y = TOP; };
  const add = (f) => pages[pages.length - 1].push(f);
  const items = flatten(quiz);
  quiz.sections.forEach((s, si) => {
    const list = items.filter((it) => it.si === si);
    if (!list.length) return;
    const written = isWritten(s.type);
    const rowH = s.type === 'word' ? 14 : s.type === 'sentence' ? 25.5 : 6.8;
    const n = s.type === 'tf' ? 2 : s.choices;
    const cols = s.type === 'word' ? 2 : s.type === 'sentence' ? 1 : Math.min(5, Math.floor((RIGHT - LEFT) / (9 + n * PITCH + 3)));
    const colW = (RIGHT - LEFT) / cols;
    let at = 0;
    while (at < list.length) {
      if (y + 6 + rowH > BOTTOM) newPage();
      heads[heads.length - 1].push({ y: y + 3, text: TYPES[s.type].name + (at ? ' (continued)' : ''), hint: `${TYPES[s.type].hint} ${s.points} point${s.points === 1 ? '' : 's'} each.` });
      y += 6;
      const fit = Math.floor((BOTTOM - y) / rowH);
      const rows = Math.min(fit, Math.ceil((list.length - at) / cols));
      const chunk = list.slice(at, at + rows * cols);
      chunk.forEach((it, k) => {
        const c = written ? k % cols : Math.floor(k / rows), r = written ? Math.floor(k / cols) : k % rows;
        const x = LEFT + c * colW, ry = y + r * rowH;
        if (!written) {
          add({ item: it, kind: 'bubbles', nx: x + 6, ny: ry + rowH / 2, bubbles: labels(it).map((l, b) => ({ label: l, x: x + 11 + b * PITCH, y: ry + rowH / 2 })) });
        } else {
          const w = colW - 8 - (cols > 1 ? 3 : 0);
          const lines = s.type === 'word' ? [{ x: x + 8, y: ry + 1, w, h: 11.5 }] : [{ x: x + 8, y: ry + 1, w, h: 11.5 }, { x: x + 8, y: ry + 12.5, w, h: 11.5 }];
          add({ item: it, kind: 'box', nx: x + 6, ny: ry + 6.7, lines });
        }
      });
      y += rows * rowH + 2;
      at += chunk.length;
    }
  });
  return { pages, heads };
}

// Student number: a tens row and a ones row of circles.
export const ID_ROWS = [0, 1].map((r) => Array.from({ length: 10 }, (_, d) => ({ label: String(d), x: 58 + d * PITCH, y: 39.5 + r * 6.4 })));

export function buildPages(quiz, { classId = '0', className = '', student = null } = {}) {
  const { pages, heads } = layoutFields(quiz);
  return pages.map((fields, p) => {
    const ops = [];
    const rect = (x, y, w, h, o) => ops.push({ op: 'rect', x, y, w, h, ...o });
    const text = (x, y, s, size, o = {}) => ops.push({ op: 'text', x, y, s: String(s), size, g: 0, ...o });
    const bubble = (b) => { ops.push({ op: 'circle', x: b.x, y: b.y, r: BUBBLE_R, stroke: 0.45, lw: 0.25 }); text(b.x, b.y + 0.95, b.label, 2.7, { align: 'center', g: 0.62 }); };
    for (const [x, y] of Object.values(MARKERS)) rect(x - MARK / 2, y - MARK / 2, MARK, MARK, { fill: 0 });
    const q = qrcode(0, 'M');
    q.addData(encodeQR(quiz, p + 1, classId, student?.no), 'Alphanumeric'); q.make();
    const n = q.getModuleCount(), m = QR.size / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c)) continue;
      let e = c; while (e + 1 < n && q.isDark(r, e + 1)) e++;
      rect(QR.x + c * m, QR.y + r * m, (e - c + 1) * m, m, { fill: 0 }); c = e;
    }
    text(LEFT, 14.5, clip(quiz.title || 'Untitled quiz', 52), 5, { bold: true });
    text(LEFT, 19.5, `${totalPoints(quiz)} points · Page ${p + 1} of ${pages.length}`, 3, { g: 0.3 });
    const line = (x, y, w) => rect(x, y, w, 0.25, { fill: 0.4 });
    text(LEFT, 27, 'Name', 3.2); if (student) text(34, 27, clip(student.name, 55), 4, { bold: true }); else line(34, 27.6, 124);
    text(LEFT, 34, 'Section', 3.2); if (className) text(36, 34, clip(className, 34), 3.6); else line(36, 34.6, 62);
    text(108, 34, 'Date', 3.2); line(118, 34.6, 40);
    if (student) text(LEFT, 44, `Student no. ${student.no}. This sheet is for this student only.`, 3, { g: 0.3 });
    else {
      text(LEFT, 40.5, 'Student no.  tens', 3); text(LEFT + 15.6, 46.9, 'ones', 3);
      ID_ROWS.forEach((row) => row.forEach(bubble));
      text(128, 40.5, 'Shade both rows.', 2.8, { g: 0.3 }); text(128, 45, 'Number 7 is 0 then 7.', 2.8, { g: 0.3 });
    }
    line(LEFT, 51.5, RIGHT - LEFT);
    for (const h of heads[p]) { text(LEFT, h.y, h.text, 3.4, { bold: true }); text(LEFT + 48, h.y, h.hint, 2.8, { g: 0.3 }); }
    for (const f of fields) {
      text(f.nx, f.ny + 1.15, f.item.n + '.', 3.2, { align: 'right', bold: true });
      if (f.kind === 'bubbles') f.bubbles.forEach(bubble);
      else f.lines.forEach((l) => rect(l.x, l.y, l.w, l.h, { stroke: 0.45, lw: 0.25 }));
    }
    return { ops, fields, hasId: !student };
  });
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function toSVG(page) {
  const g = (v) => { const h = Math.round(v * 255); return `rgb(${h},${h},${h})`; };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const st = (o) => (o.fill !== undefined ? `fill="${g(o.fill)}"` : `fill="none" stroke="${g(o.stroke)}" stroke-width="${o.lw}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="1680" height="2376"><rect width="210" height="297" fill="#fff"/>${page.ops.map((o) => {
    if (o.op === 'rect') return `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" ${st(o)}/>`;
    if (o.op === 'circle') return `<circle cx="${o.x}" cy="${o.y}" r="${o.r}" ${st(o)}/>`;
    return `<text x="${o.x}" y="${o.y}" font-family="Helvetica,Arial,sans-serif" font-size="${o.size}" ${o.bold ? 'font-weight="700"' : ''} fill="${g(o.g)}" text-anchor="${{ center: 'middle', right: 'end' }[o.align] || 'start'}">${esc(o.s)}</text>`;
  }).join('')}</svg>`;
}

// Small PDF writer: enough for rectangles, circles and Helvetica text.
export function toPDF(pages) {
  const K = 72 / 25.4, H = PAGE.h, f = (v) => (+v).toFixed(3);
  const ctx = document.createElement('canvas').getContext('2d');
  const width = (o) => { ctx.font = `${o.bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`; return ctx.measureText(o.s).width / 100 * o.size; };
  const special = { '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '€': 0x80 };
  const str = (s) => [...s].map((c) => { const k = special[c] || c.charCodeAt(0); return k > 255 || c.length > 1 ? '?' : c === '(' || c === ')' || c === '\\' ? '\\' + c : String.fromCharCode(k); }).join('');
  const content = (p) => p.ops.map((o) => {
    if (o.op === 'rect') return `${o.fill !== undefined ? o.fill + ' g' : `${o.stroke} G ${o.lw} w`} ${f(o.x)} ${f(H - o.y - o.h)} ${f(o.w)} ${f(o.h)} re ${o.fill !== undefined ? 'f' : 'S'}`;
    if (o.op === 'circle') {
      const c = o.r * 0.5523, x = o.x, y = H - o.y, r = o.r;
      return `${o.stroke} G ${o.lw} w ${f(x + r)} ${f(y)} m ${f(x + r)} ${f(y + c)} ${f(x + c)} ${f(y + r)} ${f(x)} ${f(y + r)} c ${f(x - c)} ${f(y + r)} ${f(x - r)} ${f(y + c)} ${f(x - r)} ${f(y)} c ${f(x - r)} ${f(y - c)} ${f(x - c)} ${f(y - r)} ${f(x)} ${f(y - r)} c ${f(x + c)} ${f(y - r)} ${f(x + r)} ${f(y - c)} ${f(x + r)} ${f(y)} c s`;
    }
    const dx = o.align === 'center' ? width(o) / 2 : o.align === 'right' ? width(o) : 0;
    return `BT ${o.g} g /F${o.bold ? 2 : 1} ${o.size} Tf ${f(o.x - dx)} ${f(H - o.y)} Td (${str(o.s)}) Tj ET`;
  }).join('\n');
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'];
  pages.forEach((p, i) => {
    const s = `${f(K)} 0 0 ${f(K)} 0 0 cm\n${content(p)}`;
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(PAGE.w * K)} ${f(H * K)}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
}
