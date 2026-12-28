// The teacher's markAhan+ account. They log in on the portal itself and bring a one-time code here, so
// this app never sees a password. It then gets their classes, and sends scores and links to papers.
// Paper photos never go to markAhan+: they stay on the phone and in the teacher's own Google Drive.
import { CONFIG } from './config.js';
import { S, put, getKV, setKV, newId, students, scansOf, result, changed } from './store.js';
import { pair, same } from './record.js';

export const account = () => getKV('account', null);
async function call(body) {
  let t; try { t = await (await fetch(CONFIG.portal + '?cm_action=scan', { method: 'POST', body: JSON.stringify(body) })).text(); } catch { throw new Error('markAhan+ could not be reached. Check the internet connection and try again.'); }
  let j; try { j = JSON.parse(t); } catch { throw new Error('markAhan+ is not ready for this app yet. The portal admin still has to add the Scan files.'); }
  if (j.ok) return j; if (j.login) await setKV('account', null);
  throw Object.assign(new Error(j.error || 'markAhan+ did not accept the request.'), { login: j.login });
}
const me = () => { const a = account(); return { u: a.u, key: a.key }; };
/** Trades the one-time code for a key kept on this phone. The caller asks the teacher to confirm the name before keep() is called. */
export async function redeem(code) {
  const phone = /iPhone|iPad|Android|Windows|Mac/.exec(navigator.userAgent)?.[0] || 'Phone', r = await call({ do: 'link', code, phone }), a = { u: r.u, key: r.key, name: r.name };
  return { name: a.name, keep: async () => { if (getKV('sentFor') !== a.u) { await setKV('sentScores', {}); await setKV('sentFor', a.u); } await setKV('account', { ...a, at: Date.now() }); }, refuse: () => call({ do: 'out', u: a.u, key: a.key }).catch(() => {}) };
}
export async function logOut() { const b = account() && me(); await setKV('account', null); if (b) call({ do: 'out', ...b }).catch(() => {}); }

/** Loads the teacher's classes. Students already here keep their class number, since it may be on printed sheets. */
export async function syncClasses() {
  const r = await call({ do: 'sync', ...me() }), out = { classes: r.classes.length, added: 0, full: 0, ids: 0 };
  for (const x of r.classes) {
    const tag = `${x.section}|${x.subject}`, all = [...S.classes.values()], had = all.find((k) => k.portal === tag && k.by === account().u) || all.find((k) => !k.portal && same(k.name, x.section) && (!k.subject || same(k.subject, x.subject)));
    const c = had ? structuredClone(had) : { id: newId(4, S.classes), name: x.section, subject: x.subject, boys: [], girls: [] }; c.portal = tag; c.by = account().u; c.subject ||= x.subject; c.ids = { ...(c.ids || {}) };
    for (const p of pair(x.students.map((s) => ({ name: s.n, sex: s.s, id: s.i })), students(c))) {
      let name = p.row?.name; if (p.none) { const l = p.s.sex === 'F' ? c.girls : c.boys; if (l.length < 40) { l.push(p.s.name); name = p.s.name; out.added++; } else out.full++; }
      if (name && p.s.id) { c.ids[name] = p.s.id; out.ids++; }
    }
    if (!had || JSON.stringify(had) !== JSON.stringify(c)) await put('classes', c);
  }
  const a = account(); if (a) await setKV('account', { ...a, name: r.name, synced: Date.now() }); return out;
}

function rows() { // one row for each student's scanned paper in a class that came from markAhan+
  const out = {};
  for (const q of S.quizzes.values()) for (const c of S.classes.values()) {
    if (!c.portal || c.by !== account().u) continue; // another teacher's classes stay theirs
    const mine = scansOf(q.id, c.id); if (!mine.length) continue;
    for (const s of students(c)) { if (!mine.some((x) => x.no === s.no)) continue; const r = result(q, c.id, s.no), [sec, sub] = c.portal.split('|'), k = `${q.id}:${c.id}:${s.no}`;
      out[k] = { k, q: q.id, t: q.title || 'Untitled quiz', sec, sub, no: s.no, id: s.id || '', n: s.name, s: r.score, of: r.total, c: r.pending + r.missing, f: mine.filter((x) => x.no === s.no && x.drive?.id).sort((a, b) => a.page - b.page).map((x) => x.drive.id) }; }
  }
  return out;
}
let sending = false, seen = -1;
/** Sends only what changed since the last time. */
export async function sendScores() {
  if (sending || !account() || !navigator.onLine || seen === changed.n) return 0; sending = true; const at = changed.n;
  try {
    const now = rows(), sent = { ...getKV('sentScores', {}) }, todo = [...Object.values(now).filter((r) => sent[r.k] !== JSON.stringify(r)), ...Object.keys(sent).filter((k) => !now[k]).map((k) => ({ k, del: true }))];
    for (let i = 0; i < todo.length; i += 150) { const part = todo.slice(i, i + 150); await call({ do: 'send', ...me(), rows: part }); for (const r of part) if (r.del) delete sent[r.k]; else sent[r.k] = JSON.stringify(r); await setKV('sentScores', sent); }
    seen = at; return todo.length;
  } finally { sending = false; }
}
