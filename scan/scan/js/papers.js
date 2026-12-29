// One PDF of the scanned papers, one paper per A4 page.
const latin = (s) => Uint8Array.from(s, (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));

/** pages: [{ label, blob (JPEG), w, h }] */
export function papersPDF(pages) {
  const parts = [], at = []; let size = 0;
  const add = (x) => { const p = typeof x === 'string' ? latin(x) : x; parts.push(p); size += p.length ?? p.size; };
  const obj = (n, ...body) => { at[n] = size; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`);
  obj(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
  pages.forEach((p, i) => {
    const n = 4 + i * 3, k = Math.min(555 / p.w, 780 / p.h), w = p.w * k, h = p.h * k;
    const draw = latin(`BT /F 11 Tf 20 818 Td (${p.label.replace(/[\\()]/g, '\\$&')}) Tj ET q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((595 - w) / 2).toFixed(2)} ${(805 - h).toFixed(2)} cm /I Do Q`);
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n + 1} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</I ${n + 2} 0 R>>>>>>`);
    obj(n + 1, `<</Length ${draw.length}>>stream\n`, draw, '\nendstream');
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.blob.size}>>stream\n`, p.blob, '\nendstream');
  });
  const x = size;
  add(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
