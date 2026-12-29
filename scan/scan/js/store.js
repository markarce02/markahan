// Everything stays on this device, in IndexedDB. An in-memory copy keeps the screens fast.
import { flatten, labels, layoutForm } from './layout.js';
import { verdict } from './match.js';

export const S = { quizzes: new Map(), classes: new Map(), scans: new Map(), kv: new Map() };
export const changed = { n: 0 }; // counts saves of quizzes, classes and scans, so scores are only sent again when something changed
let db;
const wrap = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
export async function openStore() {
  const rq = indexedDB.open('markahan-scan', 2);
  rq.onupgradeneeded = () => { for (const s of ['quizzes', 'classes', 'scans', 'kv', 'photos']) if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s, { keyPath: 'id' }); };
  db = await wrap(rq);
  for (const s of Object.keys(S)) for (const o of await wrap(db.transaction(s).objectStore(s).getAll())) S[s].set(o.id, o);
}
export function put(store, obj) {
  S[store].set(obj.id, obj); if (store !== 'kv') changed.n++;
  return new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(obj); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error('Could not save. The device storage may be full.')); });
}
export function drop(store, id) {
  S[store].delete(id); changed.n++;
  return new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
// Full-size photos are read only when needed, so they are not in the in-memory copy.
const change = (fn) => new Promise((res, rej) => { changed.n++; const t = db.transaction(['scans', 'photos'], 'readwrite'); fn(t.objectStore('scans'), t.objectStore('photos')); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error('Could not save. The device storage may be full.')); });
export const getPhoto = (id) => wrap(db.transaction('photos').objectStore('photos').get(id));
export async function putScan(scan, photo) { await change((s, p) => { s.put(scan); p.put({ ...photo, id: scan.id }); }); S.scans.set(scan.id, scan); }
export async function dropScan(id) { await change((s, p) => { s.delete(id); p.delete(id); }); S.scans.delete(id); }
export async function moveScan(scan, id, no) {
  const from = scan.id, photo = await getPhoto(from), next = { ...scan, id, no };
  await change((s, p) => { s.delete(from); p.delete(from); s.put(next); if (photo) p.put({ ...photo, id }); });
  S.scans.delete(from); Object.assign(scan, { id, no }); S.scans.set(id, scan);
}
export const getKV = (id, d) => S.kv.get(id)?.v ?? d;
export const setKV = (id, v) => put('kv', { id, v });
export function newId(n, taken) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s;
  do s = [...crypto.getRandomValues(new Uint8Array(n))].map((b) => A[b % 32]).join(''); while (taken.has(s));
  return s;
}

// Class numbers follow the DepEd class record: boys 1-40 (rows 14-53), girls 41-80 (rows 55-94).
export const students = (cls) => (cls ? [...cls.boys.map((name, i) => ({ no: i + 1, name, sex: 'M', row: 14 + i, id: cls.ids?.[name] })), ...cls.girls.map((name, i) => ({ no: 41 + i, name, sex: 'F', row: 55 + i, id: cls.ids?.[name] }))].filter((s) => s.name) : []);
export const studentName = (classId, no) => students(S.classes.get(classId)).find((s) => s.no === no)?.name || (no ? `Student no. ${no}` : 'Unknown student');
// Whose paper is it? A shaded number is a markAhan+ ID, or a class number from 1 to 80. Returns { cid, no }, with no 0 if nobody matches.
export function whose(n, cid) {
  const has = (c) => students(c).find((s) => String(s.id) === String(n)), here = has(S.classes.get(cid)); if (n && here) return { cid, no: here.no };
  if (n > 80) { const all = [...S.classes.values()].filter(has); return all.length === 1 ? { cid: all[0].id, no: has(all[0]).no } : { cid, no: 0 }; }
  return { cid, no: n };
}
export const scansOf = (quizId, classId) => [...S.scans.values()].filter((s) => s.quizId === quizId && (classId === undefined || s.classId === classId));
export const scanId = (q, c, no, page) => (no ? `${q}:${c}:${no}:${page}` : `${q}:${c}:u${Date.now()}${Math.floor(Math.random() * 1000)}:${page}`);

export function markItem(item, scan) { return verdict(item, scan?.answers[item.i], labels(item)); }
export function result(quiz, classId, no) {
  const mine = scansOf(quiz.id, classId).filter((s) => s.no === no); if (!mine.length) return null;
  const seen = new Set(mine.map((s) => s.page)).size, pages = (mine[0].v && layoutForm(quiz, mine[0].v)?.length) || seen, items = flatten(quiz);
  let score = 0, pending = 0, total = 0; const detail = [];
  for (const it of items) {
    const scan = mine.find((s) => s.answers[it.i]), v = markItem(it, scan); total += it.points;
    if (v.mark === null) pending++; else score += v.mark * it.points;
    detail.push({ item: it, scan, v });
  }
  return { score, total, pending, missing: Math.max(0, pages - seen), detail };
}
export function toCheck(quiz) { // answers waiting for the teacher, grouped by question
  const items = flatten(quiz), out = new Map(); let unread = 0, nokey = 0;
  for (const scan of scansOf(quiz.id)) for (const it of items) {
    if (!scan.answers[it.i]) continue;
    const v = markItem(it, scan); if (v.mark !== null) continue;
    if (v.why === 'nokey') { nokey++; continue; }
    if (v.why === 'unread') unread++;
    if (!out.has(it.i)) out.set(it.i, []); out.get(it.i).push({ item: it, scan, v });
  }
  return { groups: [...out.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]), count: [...out.values()].reduce((a, g) => a + g.length, 0), unread, nokey };
}
