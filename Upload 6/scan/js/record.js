// Puts scores into the DepEd Excel class record (.xlsm) on this device. Only the score cells and the
// file's "recalculate when opened" setting change; every other part is copied byte for byte.
const enc = new TextEncoder(), dec = new TextDecoder();
const pipe = async (u8, stream) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (d) => { let c = 0xffffffff; for (const b of d) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const BAD = 'This file could not be read as an Excel class record.';

export class Zip {
  constructor(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error(BAD);
    this.list = []; let p = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n; n--) {
      if (p + 46 > u8.length || v.getUint32(p, true) !== 0x02014b50) throw new Error(BAD);
      const nl = v.getUint16(p + 28, true), size = v.getUint32(p + 20, true), at = v.getUint32(p + 42, true), start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      this.list.push({ name: dec.decode(u8.subarray(p + 46, p + 46 + nl)), flags: v.getUint16(p + 8, true) & 0x0800, method: v.getUint16(p + 10, true), time: v.getUint32(p + 12, true), crc: v.getUint32(p + 16, true), full: v.getUint32(p + 24, true), data: u8.subarray(start, start + size) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
  }
  has(name) { return this.list.some((x) => x.name === name); }
  async text(name) { const f = this.list.find((x) => x.name === name); if (!f || ![0, 8].includes(f.method)) throw new Error(BAD); return dec.decode(f.method ? await pipe(f.data, new DecompressionStream('deflate-raw')) : f.data); }
  async set(name, text) { const f = this.list.find((x) => x.name === name), u = enc.encode(text); Object.assign(f, { method: 8, crc: crc32(u), full: u.length, data: await pipe(u, new CompressionStream('deflate-raw')) }); }
  blob(type) {
    const out = [], dir = []; let at = 0, dirSize = 0;
    for (const f of this.list) {
      const name = enc.encode(f.name), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      const common = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, f.flags, true); d.setUint16(o + 4, f.method, true); d.setUint32(o + 6, f.time, true); d.setUint32(o + 10, f.crc, true); d.setUint32(o + 14, f.data.length, true); d.setUint32(o + 18, f.full, true); d.setUint16(o + 22, name.length, true); };
      h.setUint32(0, 0x04034b50, true); common(h, 4);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); common(c, 6); c.setUint32(42, at, true);
      out.push(h.buffer, name, f.data); at += 30 + name.length + f.data.length; dir.push(c.buffer, name); dirSize += 46 + name.length;
    }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.list.length, true); e.setUint16(10, this.list.length, true); e.setUint32(12, dirSize, true); e.setUint32(16, at, true);
    return new Blob([...out, ...dir, e.buffer], { type });
  }
}

/* ---------- Cells ---------- */
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const cellAt = (xml, ref) => xml.match(new RegExp(`<c\\s[^>]*?\\br="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`))?.[0];
function value(xml, ref, shared) {
  const c = cellAt(xml, ref); if (!c) return '';
  if (/^<c\s[^>]*\bt="inlineStr"/.test(c)) return plain(c.match(/<is>([\s\S]*?)<\/is>/)?.[1] || '').trim();
  const v = plain(c.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] || '');
  return (/^<c\s[^>]*\bt="s"/.test(c) ? shared[+v] ?? '' : v).trim();
}
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const lastFirst = (s) => { const p = String(s).split(',').map(fold); return p.length > 1 && p[0] && p[1] ? p[0] + '|' + p[1] : null; };
export const same = (a, b) => fold(a).replace(/ /g, '') === fold(b).replace(/ /g, '');

const START = { WW: 7, PT: 25, ST1: 38, ST2: 39, TE: 40 }, COUNT = { WW: 15, PT: 10, ST1: 1, ST2: 1, TE: 1 };
const letters = (n) => { let s = ''; for (; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

/** Pairs each student with one row. A name that fits two rows, or two students that fit one row, is left out. */
export function pair(list, rows) {
  const hits = list.map((s) => {
    const pool = rows.filter((r) => r.sex === s.sex), one = (f) => { const h = pool.filter(f); return h.length ? h : null; }, me = fold(s.name), lf = lastFirst(s.name);
    return one((r) => fold(r.name) === me) || (lf && one((r) => lastFirst(r.name) === lf))
      // "CRUZ, JUAN SANTOS": the middle name follows the first name without its own comma
      || (lf && one((r) => String(r.name).split(',').length === 2 && fold(r.name).startsWith(me + ' '))) || [];
  });
  return list.map((s, i) => { const h = hits[i]; return { s, none: !h.length, row: h.length === 1 && hits.filter((x) => x.length === 1 && x[0] === h[0]).length === 1 ? h[0] : null, why: h.length ? 'the name fits more than one learner' : 'the name is not in this class record' }; });
}

/** job: { term, comp, no, hps, scores: [{ name, sex, score }] }. Throws if the file does not fit; never replaces a different score. */
export async function fillRecord(file, job) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to fill the class record. Update it, or use a computer.');
  if (!COUNT[job.comp] || job.no < 1 || job.no > COUNT[job.comp]) throw new Error('Choose the class record column first.');
  const zip = new Zip(new Uint8Array(await file.arrayBuffer())), WB = 'xl/workbook.xml';
  let wb = await zip.text(WB); const rels = await zip.text('xl/_rels/workbook.xml.rels'), path = {};
  for (const [s] of wb.matchAll(/<sheet\s[^>]*>/g)) {
    const id = s.match(/\br:id="([^"]+)"/)?.[1], rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.match(/\bId="([^"]+)"/)?.[1] === id), t = rel?.match(/\bTarget="([^"]+)"/)?.[1];
    if (t) path[plain(s.match(/\bname="([^"]*)"/)[1]).trim().toUpperCase()] = t[0] === '/' ? t.slice(1) : 'xl/' + t;
  }
  const term = path['TERM ' + job.term]; if (!term || !path['INPUT DATA'] || !path.SUMMARY) throw new Error('This is not the DepEd class record. It needs the INPUT DATA, TERM and SUMMARY sheets.');
  const shared = zip.has('xl/sharedStrings.xml') ? [...(await zip.text('xl/sharedStrings.xml')).matchAll(/<si\s*\/>|<si>([\s\S]*?)<\/si>/g)].map((m) => [...(m[1] || '').replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => plain(t[1])).join('')) : [];
  const input = await zip.text(path['INPUT DATA']); let xml = await zip.text(term);

  const info = {}; for (let r = 1; r <= 46; r++) { const k = fold(value(input, 'C' + r, shared)); for (const [name, words] of [['section', ['SECTION NAME', 'SECTION']], ['subject', ['SUBJECT NAME', 'SUBJECT']], ['grade', ['GRADE LEVEL']]]) if (words.includes(k)) info[name] = value(input, 'E' + r, shared); }
  const rows = [];
  for (let r = 14; r <= 94; r++) {
    if (r === 54) continue;
    const src = (cellAt(xml, 'C' + r) || '').match(/<f[^>]*>[^<]*INPUT DATA(?:'|&apos;)!\$?([A-Z]+)\$?(\d+)/), name = (src && value(input, src[1] + src[2], shared)) || value(xml, 'C' + r, shared);
    if (name) rows.push({ r, name, sex: r < 54 ? 'M' : 'F' });
  }
  if (!rows.length) throw new Error('This class record has no learner names yet.');

  const col = letters(START[job.comp] + job.no - 1), changes = [];
  const number = (ref) => { const v = value(xml, ref, shared); return v === '' ? null : Number(v); };
  const write = (ref, n) => {
    const c = cellAt(xml, ref); if (!c || /<f[\s>/]/.test(c)) throw new Error(`Cell ${ref} is not a score cell, so this class record has a different layout.`);
    const attrs = c.match(/^<c\s([^>]*?)\/?>/)[1].replace(/\s*\bt="[^"]*"/, '').trim(), at = xml.indexOf(c); xml = xml.slice(0, at) + `<c ${attrs}><v>${n}</v></c>` + xml.slice(at + c.length); changes.push(ref);
  };
  const top = number(col + '12'); if (top !== null && top !== job.hps) throw new Error(`That column already has a highest possible score of ${top}, but this quiz has ${job.hps}. Choose another column.`);
  const out = { file: null, info, col, written: 0, already: 0, problems: [] };
  for (const { s, row, why } of pair(job.scores, rows)) {
    if (!row) { out.problems.push(`${s.name}: ${why}`); continue; }
    const now = number(col + row.r);
    if (now === s.score) out.already++; else if (now !== null) out.problems.push(`${s.name}: already has ${Number.isNaN(now) ? 'text in the cell' : now}, so ${s.score} was not written`); else { write(col + row.r, s.score); out.written++; }
  }
  if (!out.written) return out;
  if (top === null) write(col + '12', job.hps);
  await zip.set(term, xml);

  // The saved grades in SUMMARY are now out of date. Clear them so markAhan+ shows "empty", not an old grade, until Excel recalculates.
  const sum = await zip.text(path.SUMMARY);
  await zip.set(path.SUMMARY, sum.replace(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (c) => (/^<c\s[^>]*\br="[DEF]\d+"/.test(c) && !/^<c\s[^>]*\bt="/.test(c) && /<f[\s>/]/.test(c) ? c.replace(/<v>[^<]*<\/v>/, '') : c)));
  wb = /<calcPr[^>]*\/>/.test(wb) ? wb.replace(/<calcPr([^>]*?)\s*\/>/, (_, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`) : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  await zip.set(WB, wb);
  out.file = zip.blob(/\.xlsx$/i.test(file.name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.ms-excel.sheet.macroEnabled.12');
  return out;
}
