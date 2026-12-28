// Decides how a written answer compares with the accepted answers.
export const normalize = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9.%+\-/]+/g, ' ').replace(/(^|\s)[.\-/]+|[.\-/]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
export const accepted = (key) => String(key ?? '').split(/\n|;/).map((s) => s.trim()).filter(Boolean);

export function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const slack = (s) => (/\d/.test(s) || s.length <= 3 ? 0 : s.length <= 6 ? 1 : s.length <= 10 ? 2 : Math.floor(s.length * 0.2));

// ok: same words. near: small misspelling, teacher confirms. no: different, teacher confirms.
export function judge(text, key) {
  const t = normalize(text), list = accepted(key).map(normalize).filter(Boolean);
  if (!list.length) return 'nokey';
  if (!t) return 'no';
  if (list.includes(t)) return 'ok';
  const tight = t.replace(/ /g, '');
  const far = list.map((k) => { const kk = k.replace(/ /g, ''), d = distance(tight, kk); return d <= slack(kk) ? 0 : d / Math.max(kk.length, 1); });
  return Math.min(...far) === 0 ? 'near' : Math.min(...far) <= 0.55 ? 'unsure' : 'no'; // unsure: could be a misreading, so no suggestion
}

// Full verdict for one item. mark is 1, 0 or null (still needs the teacher).
export function verdict(item, ans, labels) {
  if (!ans) return { mark: null, why: 'missing', shown: '' };
  if (item.type === 'mc' || item.type === 'tf') {
    const shown = ans.pick >= 0 ? labels[ans.pick] : '';
    if (ans.override !== undefined) return { mark: ans.override, why: 'teacher', shown };
    if (item.key === undefined || item.key === null || item.key === '') return { mark: null, why: 'nokey', shown };
    if (ans.flag) return { mark: null, why: ans.flag, shown, suggest: ans.flag === 'double' ? 0 : +(shown === item.key) };
    return { mark: +(shown === item.key), why: ans.pick < 0 ? 'blank' : 'auto', shown };
  }
  const lines = ans.lines.filter((l) => !l.blank), shown = lines.map((l) => l.text ?? '').join(' ').trim();
  if (ans.override !== undefined) return { mark: ans.override, why: 'teacher', shown };
  if (!lines.length) return { mark: 0, why: 'blank', shown: '' };
  if (lines.some((l) => l.text === null)) return { mark: null, why: 'unread', shown: '' };
  const j = judge(shown, item.key);
  if (j === 'ok') return { mark: 1, why: 'auto', shown };
  return { mark: null, why: j, shown, suggest: j === 'near' ? 1 : j === 'no' ? 0 : undefined };
}
