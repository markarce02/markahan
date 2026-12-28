// markAhan+ ID numbers, read from the school's ZipGrade import files (CSV).
import { pair } from './record.js';
import { students } from './store.js';

function rows(text) { // small CSV reader: quotes, commas and line breaks inside quotes
  const out = [[]]; let v = '', q = false; text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { v += c; i++; } else q = false; } else v += c; } else if (c === '"') q = true; else if (c === ',') { out[out.length - 1].push(v); v = ''; } else if (c === '\n') { out[out.length - 1].push(v); v = ''; out.push([]); } else if (c !== '\r') v += c; }
  out[out.length - 1].push(v); return out;
}
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// "SURNAME, First M." in the file and "SURNAME, FIRST" in a class list are the same student: the middle initial is left out.
const short = (s) => { const p = s.split(','); return plain(p[0]) + '|' + plain((p[1] || '').trim().replace(/(\s+[A-Za-zÑñ]{1,2}\.?)+$/, '')); };
// Returns the sections found: { name, fits(className), people: [{ name, id, sex, at }] }.
export function readIds(texts) {
  const found = new Map();
  for (const t of texts) {
    const [head, ...body] = rows(t), col = (re) => head.findIndex((h) => re.test(h)), sec = col(/section|class/i), last = col(/last/i), first = col(/first/i), id = col(/zipgrade|student.*id|\bid\b/i), ref = col(/external/i);
    if (sec < 0 || last < 0 || id < 0) throw new Error('This file has no section, last name and ID columns. Choose the ZipGrade import CSV files.');
    for (const r of body) {
      const num = (r[id] || '').trim(); if (!/^\d{1,5}$/.test(num) || !(r[last] || '').trim()) continue;
      const name = (r[sec].split('|').pop() || '').replace(/\s*-\s*/g, '-').trim(), full = r[last].trim() + (r[first]?.trim() ? `${r[last].includes(',') ? ' ' : ', '}${r[first].trim()}` : ''), m = (r[ref] || '').match(/([BG])\s*(\d+)\s*$/i);
      if (!found.has(plain(name))) { const k = plain(name), bare = k.replace(/^\d+/, ''); found.set(k, { name, people: [], fits: (c) => { const x = plain(c).replace(/^GRADE/, ''); return x === k || (x.replace(/^\d+/, '') === bare && (!/^\d/.test(x) || !/^\d/.test(k))); } }); }
      const people = found.get(plain(name)).people; if (!people.some((p) => p.id === num)) people.push({ name: full, id: num, sex: m?.[1].toUpperCase() === 'G' ? 'F' : 'M', at: m ? +m[2] : 0 });
    }
  }
  if (!found.size) throw new Error('No student IDs were found in this file.');
  return [...found.values()];
}
// Gives the IDs to matching students by name. A section without a class yet becomes a new class.
export function addIds(sections, classes, newId) {
  const changed = [], left = []; let matched = 0;
  for (const s of sections) {
    let mine = [...classes.values()].filter((c) => s.fits(c.name));
    if (!mine.length) { const c = { id: newId(4), name: s.name, subject: '', boys: [], girls: [] }; for (const p of [...s.people].sort((a, b) => a.at - b.at)) { const l = p.sex === 'F' ? c.girls : c.boys; if (l.length < 40) l.push(p.name); } classes.set(c.id, c); mine = [c]; }
    for (const c of mine) { // the same section can be there once for each subject
      const ids = { ...(c.ids || {}) }, list = students(c), took = new Set();
      for (const p of s.people) { const hit = list.find((x) => plain(x.name) === plain(p.name) && !took.has(x.no)); if (hit) { ids[hit.name] = p.id; took.add(hit.no); p.done = true; } }
      for (const p of s.people.filter((x) => !x.done)) { const fit = list.filter((x) => short(x.name) === short(p.name) && x.sex === p.sex), twins = s.people.filter((x) => short(x.name) === short(p.name) && x.sex === p.sex); if (fit.length === 1 && twins.length === 1 && !took.has(fit[0].no)) { ids[fit[0].name] = p.id; took.add(fit[0].no); p.done = true; } }
      for (const r of pair(s.people.filter((p) => !p.done), list.filter((x) => !took.has(x.no)))) { if (r.none || !r.row) left.push(r.s.name); else ids[r.row.name] = r.s.id; }
      matched += list.filter((x) => ids[x.name]).length; c.ids = ids; changed.push(c); for (const p of s.people) delete p.done;
    }
  }
  return { changed, matched, left };
}
