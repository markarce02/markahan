import { TYPES, isWritten, flatten, totalPoints, labels, structureCode, layoutForm, geo, arrange, mostCopies, buildForms, onPaper, PAPERS, toSVG, toPDF } from './layout.js';
import { locate, scaleCanvas, toPicture } from './imaging.js';
import { takeFrom } from './scan-core.js';
import { openScanner, look, take } from './scanner.js';
import { makeAim } from './aim.js';
import { S, openStore, put, drop, getPhoto, putScan, dropScan, moveScan, getKV, setKV, newId, students, studentName, scansOf, scanId, whose, markItem, result, toCheck } from './store.js';
import { readerReady, downloadReader, readImage, READER_MB } from './reader.js';
import { CONFIG } from './config.js';
import { driveSet, driveOn, driveOff, signIn, finishSignIn, savePaper, driveUser } from './drive.js';
import { papersPDF } from './papers.js';
import { fillRecord, pair, same } from './record.js';
import { readIds, addIds } from './ids.js';
import { account, redeem, logOut, syncClasses, sendScores } from './account.js';

const $ = (s, r = document) => r.querySelector(s), view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let hasReader = false, readerError = '', route = [], printOpt = { classId: null, kind: 'blank' };

function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3200); }
function ask(title, body, ok) {
  const d = $('#ask'); d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row end"><button value="no" class="quiet">Cancel</button><button value="yes" class="danger">${esc(ok)}</button></div></form>`;
  d.returnValue = ''; d.showModal(); return new Promise((r) => { d.onclose = () => r(d.returnValue === 'yes'); });
}
async function save(store, obj) { try { await put(store, obj); } catch (e) { toast(e.message, true); throw e; } }
function saveFile(blob, name, share) {
  const file = new File([blob], name, { type: blob.type });
  if ((share ? /iPhone|iPad|iPod|Android/ : /iPhone|iPad|iPod/).test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') toast('Could not open the share sheet.', true); }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const safeName = (s) => (s || 'quiz').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'quiz';

/* ---------- Screens ---------- */
const TABS = [['key', 'Answers'], ['print', 'Print'], ['scan', 'Scan'], ['check', 'Check'], ['scores', 'Scores']];
const head = (title, back, extra = '') => `<header class="top">${back ? `<a class="back" href="${back}" aria-label="Back">‹</a>` : ''}<div class="brand"><span class="bn">markAhan<b>+</b> Snap</span><h1>${title}</h1></div>${extra}${appBtns()}<span class="net" title="Connection"></span></header>`;
// Install and full screen
const ICON = { inst: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 17v3h16v-3"/></svg>', fs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>', fsx: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>' };
const appBtns = () => `<button type="button" class="hb inst" data-act="install" aria-label="Install the app" title="Install the app">${ICON.inst}</button><button type="button" class="hb fs" data-act="fullscreen" aria-label="Full screen" title="Full screen">${ICON.fs}${ICON.fsx}</button>`;
let installEv = null, fsTried = false;
const mq = (m) => matchMedia(`(display-mode: ${m})`).matches;
const installed = () => mq('fullscreen') || mq('standalone') || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const fsOK = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen) && !mq('fullscreen');
const fsAuto = () => localStorage.getItem('snap-fullscreen') !== '0';
const fsOn = () => { const d = document.documentElement; try { return Promise.resolve(d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen()).catch(() => {}); } catch { return Promise.resolve(); } };
const fsOff = () => { try { return Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen).call(document)).catch(() => {}); } catch { return Promise.resolve(); } };
const appState = () => { const b = document.body.classList; b.toggle('can-install', !installed() && (!!installEv || isIOS)); b.toggle('can-fs', fsOK()); b.toggle('is-fs', !!fsEl()); };

function home() {
  const qs = [...S.quizzes.values()].sort((a, b) => b.made - a.made);
  view.innerHTML = head('Quizzes') + `<section class="pad">
    ${hasReader ? '' : `<div class="note"><b>Handwriting reader not on this device yet</b><p>Bubbles work now. To read written answers offline, download the reader once (${READER_MB} MB, use Wi-Fi).</p><button data-act="getReader">Download reader</button><progress id="dl" max="1" value="0" hidden></progress></div>`}
    ${account() ? '' : '<div class="note"><b>Log in with your markAhan+ account</b><p>Your sections and students load by themselves, and scores show in your portal account.</p><a class="btn" href="#/login">Log in with markAhan+</a></div>'}
    <div class="row between"><h2>Quizzes</h2><button data-act="newQuiz">New quiz</button></div>
    ${qs.length ? `<ul class="list">${qs.map((q) => { const c = toCheck(q).count, n = scansOf(q.id).length; return `<li><a href="#/quiz/${q.id}/${n ? 'scores' : 'key'}"><b>${esc(q.title || 'Untitled quiz')}</b><span>${plural(flatten(q).length, 'item')} · ${plural(totalPoints(q), 'point')} · ${plural(n, 'page')} scanned</span></a>${c ? `<a class="tag" href="#/quiz/${q.id}/check">${c} to check</a>` : ''}</li>`; }).join('')}</ul>`
    : '<p class="empty">No quizzes yet. Make one, print its answer sheets, then scan the papers with your phone.</p>'}</section>`;
}

const quizTabs = (q, tab) => head(esc(q.title || 'Untitled quiz'), '#/') + `<nav class="tabs">${TABS.map(([k, n]) => `<a href="#/quiz/${q.id}/${k}" ${k === tab ? 'aria-current="page"' : ''}>${n}${k === 'check' && toCheck(q).count ? `<i>${toCheck(q).count}</i>` : ''}</a>`).join('')}</nav>`;

function keyTab(q) {
  const locked = scansOf(q.id).length > 0; let n = 0;
  view.innerHTML = quizTabs(q, 'key') + `<section class="pad"><label class="field">Title<input data-in="title" value="${esc(q.title)}" maxlength="80" placeholder="Science 7 Quiz 1"></label>
    ${locked ? '<p class="note">Papers have been scanned, so the number of items is locked. You can still correct the answers, and scores update by themselves. <button class="link" data-act="copyQuiz">Make a copy to change the layout</button></p>' : ''}
    ${q.sections.map((s, si) => `<fieldset class="sec" data-si="${si}"><legend>${TYPES[s.type].name}</legend>
      <div class="row wrap"><label>Items <input type="number" inputmode="numeric" min="1" max="100" value="${s.items.length}" data-in="count" ${locked ? 'disabled' : ''}></label>
      ${s.type === 'mc' ? `<label>Choices <select data-in="choices" ${locked ? 'disabled' : ''}>${[3, 4, 5].map((c) => `<option ${c === s.choices ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
      <label>Points each <input type="number" inputmode="numeric" min="1" max="50" value="${s.points}" data-in="points"></label>
      ${locked ? '' : `<button class="link bad" data-act="delSection">Remove</button>`}</div>
      ${isWritten(s.type) ? '<p class="hint">Type the accepted answers. Separate different ones with a semicolon, like: H2O; water</p>' : ''}
      <ol class="${isWritten(s.type) ? 'written' : 'keys'}">${s.items.map((it, ii) => { n++; const it2 = { type: s.type, choices: s.choices }; return `<li data-ii="${ii}"><span class="num">${n}</span>${isWritten(s.type) ? `<input data-in="answer" aria-label="Answers for item ${n}" value="${esc(it.key)}" autocapitalize="off" placeholder="Accepted answers">` : labels(it2).map((l) => `<button class="bub" data-act="setKey" data-l="${l}" aria-pressed="${it.key === l}" aria-label="Item ${n}: ${l}">${l}</button>`).join('')}</li>`; }).join('')}</ol></fieldset>`).join('')}
    ${locked ? '' : `<h2>Add items</h2><div class="row wrap">${Object.entries(TYPES).map(([k, t]) => `<button class="quiet" data-act="addSection" data-t="${k}">${t.name}</button>`).join('')}</div>`}
    <hr><div class="row wrap"><button class="quiet" data-act="copyQuiz">Copy quiz</button><button class="quiet bad" data-act="delQuiz">Delete quiz</button></div></section>`;
}

const classSelect = (val, none, attr) => `<select ${attr}>${none ? `<option value="0">${none}</option>` : ''}${[...S.classes.values()].map((c) => `<option value="${c.id}" ${c.id === val ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;

function printTab(q) {
  if (!flatten(q).length) { view.innerHTML = quizTabs(q, 'print') + '<p class="empty pad">Add items on the Answers tab first.</p>'; return; }
  if (!S.classes.has(printOpt.classId)) printOpt.classId = S.classes.keys().next().value || '0';
  if (printOpt.classId === '0') printOpt.kind = 'blank';
  const named = printOpt.kind === 'each', cls = named ? S.classes.get(printOpt.classId) : null, o = sheetOf(q), a = arrange(q, o.paper, o.copies, named), best = mostCopies(q, o.paper, named), forms = a ? makeForms(q, a, cls) : [], sheets = a ? onPaper(forms.slice(0, a.cols * a.rows * (named ? 1 : a.parts)), o.paper, a) : [], total = a ? Math.ceil(forms.length / (a.cols * a.rows)) : 0, custom = !o.auto && (![1, 2, 4].includes(o.copies) || printOpt.custom), fit = mostCopies(q, o.paper, named, true);
  view.innerHTML = quizTabs(q, 'print') + `<section class="pad">
    <div class="choice"><label><input type="radio" name="k" data-in="pKind" value="blank" ${named ? '' : 'checked'}> Blank sheet to photocopy. Students write their name and shade their markAhan+ ID</label><label><input type="radio" name="k" data-in="pKind" value="each" ${named ? 'checked' : ''} ${S.classes.size ? '' : 'disabled'}> One sheet per student, name already printed</label></div>
    ${named ? `<label class="field">Class${classSelect(printOpt.classId, '', 'data-in="pClass"')}</label><p class="hint">${plural(students(cls).length, 'student')}</p>` : S.classes.size ? '' : '<p class="hint"><a href="#/classes">Add a class</a> to print names.</p>'}
    <div class="two"><label class="field">Paper size<select data-in="pPaper">${Object.entries(PAPERS).map(([k, p]) => `<option value="${k}" ${k === o.paper ? 'selected' : ''}>${p.name}</option>`).join('')}</select></label>
    <label class="field">Copies on each paper<select data-in="pCopies"><option value="auto" ${o.auto ? 'selected' : ''}>Best fit (${fit})</option>${[1, 2, 4].map((n) => `<option value="${n}" ${!custom && !o.auto && n === o.copies ? 'selected' : ''}>${n}</option>`).join('')}<option value="0" ${custom ? 'selected' : ''}>Other number</option></select></label></div>
    ${custom ? `<label class="field">How many copies on each paper<input type="number" min="1" max="20" data-in="pCustom" value="${o.copies}"></label>` : ''}
    ${!a ? `<p class="note bad">${plural(o.copies, 'copy').replace('copys', 'copies')} cannot fit on this paper. ${best ? `The most that fits is ${best}.` : 'Choose fewer copies or a bigger paper.'}</p>` : a.parts > 1 ? `<p class="note">These items need ${a.parts} parts per student at this size. ${best ? `To keep each student on one part, use ${best === 1 ? '1 copy' : `up to ${best} copies`} on each paper.` : 'Use fewer copies for fewer parts.'}</p>` : `<p class="hint">${o.copies < fit ? `This leaves empty space on the paper. ${plural(fit, 'copy').replace('copys', 'copies')} would fill it.` : `Each sheet is only as big as the items need.${best > o.copies ? ` Up to ${best} can fit, but smaller.` : ''}`}</p>`}
    <button data-act="pdf" ${a && forms.length ? '' : 'disabled'}>Save PDF (${plural(total, 'paper')})</button>
    <p class="hint">Print on the paper size you chose, at 100% or "actual size". ${a && a.cols * a.rows > 1 ? 'Cut along the dashed lines before scanning. ' : ''}Use dark pencil or pen.</p>
    <div class="sheets">${sheets.map(toSVG).join('')}</div></section>`;
}
const sheetOf = (q) => { const o = { paper: 'a4', ...(q.sheet || {}) }; return { ...o, auto: !o.copies, copies: o.copies || mostCopies(q, o.paper, printOpt.kind === 'each', true) }; }; // no number chosen: as many as fit well
function makeForms(q, a, cls) { // in the order they go on the paper
  const o = { classId: cls?.id || '0', className: cls?.name || '' };
  if (cls) return students(cls).flatMap((student) => buildForms(q, a.v, { ...o, student }));
  return buildForms(q, a.v, o).flatMap((f) => Array(a.cols * a.rows).fill(f)); // a whole paper of part 1, then part 2
}
// Sizes of the sheets printed from a quiz, newest first.
const formsOf = (q) => [...(q.prints || [])].reverse().flatMap((v) => (layoutForm(q, v) || []).map((p) => [v, p.h]));
const allForms = () => { const seen = new Set(); return [...S.quizzes.values()].flatMap(formsOf).filter((f) => { const k = f.join(); if (seen.has(k)) return false; seen.add(k); return true; }); };

function scanTab(q) {
  if (!flatten(q).length) { view.innerHTML = quizTabs(q, 'scan') + '<p class="empty pad">Add items on the Answers tab first.</p>'; return; }
  const cid = getKV('scanClass:' + q.id, S.classes.keys().next().value || '0');
  view.innerHTML = quizTabs(q, 'scan') + `<section class="pad"><label class="field">Class for sheets without a printed name${classSelect(cid, 'No class', 'id="scanClass" data-in="scanClass"')}</label>
    <div class="cam"><div class="cambar"><button data-act="camera" aria-label="Close camera">✕</button><b>Scanning: ${esc(q.title || 'Untitled quiz')}</b><button data-act="torch" id="torch" aria-pressed="false" hidden>Light</button></div><div class="view"><video id="video" playsinline muted hidden></video><canvas id="overlay"></canvas><div id="shot"></div></div><p id="camMsg" role="status">Start the camera, then put the black squares in the four corner windows. It takes the picture by itself.</p></div>
    <div class="row wrap"><button data-act="camera" id="camBtn">Start camera</button><label class="btn quiet">Choose photos<input type="file" id="photos" accept="image/*" multiple hidden></label></div>
    <label class="inline"><input type="checkbox" id="replace"> Replace papers I already scanned</label>
    ${driveLine()}<ul class="log" id="log" aria-live="polite"></ul></section>`;
}

const readerLine = (c) => (!c.unread ? '' : hasReader ? (readerError ? `<p class="note bad">The reader stopped: ${esc(readerError)} You can mark these by hand. <button class="link" data-act="retryReader">Try again</button></p>` : `<p class="note">Reading handwriting. ${plural(c.unread, 'answer')} left. You can start marking now.</p>`) : `<p class="note">The handwriting reader is not on this device, so mark these by eye, or <a href="#/">download it</a>.</p>`);
const cropImgs = (a) => (a.lines ? a.lines.filter((l) => !l.blank).map((l) => `<img src="${l.image}" alt="Written answer">`).join('') : a.image ? `<img src="${a.image}" alt="Shaded row">` : '');
const WHY = { near: 'Close to the answer', no: 'Does not match', unsure: 'Not sure, please look', unread: 'Not read yet', double: 'More than one shaded', faint: 'Shading is light' };

function checkTab(q) {
  const c = toCheck(q);
  view.innerHTML = quizTabs(q, 'check') + `<section class="pad">${c.nokey ? `<p class="note">${plural(c.nokey, 'answer')} cannot be scored because the item has no key. <a href="#/quiz/${q.id}/key">Add the answers</a></p>` : ''}${readerLine(c)}
    ${c.groups.map((g) => { const it = g[0].item, sug = g.filter((x) => x.v.suggest !== undefined).length; return `<article class="group" data-i="${it.i}"><header class="row between"><h2>Item ${it.n} <small>${esc(it.key)}</small></h2>${sug > 1 ? `<button class="quiet" data-act="acceptAll">Accept ${sug} suggestions</button>` : ''}</header>
      <div class="cards">${g.map(({ scan, v }) => `<div class="card" data-scan="${esc(scan.id)}"><div class="crop">${cropImgs(scan.answers[it.i])}</div><p><b>${esc(v.shown || '')}</b> <span>${WHY[v.why] || ''} · ${esc(studentName(scan.classId, scan.no))}</span></p>
      <div class="row marks"><button data-act="mark" data-m="1" class="ok ${v.suggest === 1 ? 'sug' : ''}">✓ Correct</button><button data-act="mark" data-m="0" class="no ${v.suggest === 0 ? 'sug' : ''}">✗ Wrong</button></div></div>`).join('')}</div></article>`; }).join('')}
    ${c.count ? '' : `<p class="empty">Nothing to check. ${scansOf(q.id).length ? `<a href="#/quiz/${q.id}/scores">See the scores</a>` : 'Scan some papers first.'}</p>`}</section>`;
}

const REC = [['WW', 'Written Works', 15], ['PT', 'Performance Tasks', 10], ['ST1', 'Summative Test 1', 0], ['ST2', 'Summative Test 2', 0], ['TE', 'Term Exam', 0]];
const classIds = (q) => { const ids = new Set(scansOf(q.id).map((s) => s.classId)); return [...ids]; };
function rowsFor(q, cid) {
  const list = S.classes.has(cid) ? students(S.classes.get(cid)) : [], extra = [...new Set(scansOf(q.id, cid).map((s) => s.no))].filter((n) => n && !list.some((s) => s.no === n)).sort((a, b) => a - b).map((no) => ({ no, name: `Student no. ${no}`, sex: no > 40 ? 'F' : 'M', row: no > 40 ? no + 14 : no + 13 }));
  return [...list, ...extra].map((s) => ({ ...s, r: result(q, cid, s.no) }));
}
const done = (s) => s.r && !s.r.pending && !s.r.missing;

function scoresTab(q) {
  const ids = classIds(q);
  if (!ids.length) { view.innerHTML = quizTabs(q, 'scores') + '<p class="empty pad">No papers scanned yet.</p>'; return; }
  const cid = ids.includes(scoresTab.cid) ? scoresTab.cid : (scoresTab.cid = ids[0]), rows = rowsFor(q, cid), ok = rows.filter(done), rec = { term: 1, comp: 'WW', no: 1, ...(q.record || {}) };
  const lost = scansOf(q.id, cid).filter((s) => !s.no), avg = ok.length ? ok.reduce((a, s) => a + s.r.score, 0) / ok.length : 0;
  const stats = flatten(q).map((it) => { const m = rows.filter((s) => s.r).map((s) => s.r.detail[it.i].v.mark).filter((v) => v !== null); return { it, p: m.length ? m.reduce((a, b) => a + b, 0) / m.length : null }; }).filter((x) => x.p !== null).sort((a, b) => a.p - b.p);
  const filled = getKV('filled:' + q.id + ':' + cid);
  view.innerHTML = quizTabs(q, 'scores') + `<section class="pad">${ids.length > 1 ? `<label class="field">Class<select data-in="sClass">${ids.map((i) => `<option value="${i}" ${i === cid ? 'selected' : ''}>${esc(S.classes.get(i)?.name || 'No class')}</option>`).join('')}</select></label>` : `<p class="hint">${esc(S.classes.get(cid)?.name || 'No class')}</p>`}
    ${lost.length ? `<div class="note"><b>${plural(lost.length, 'paper')} without a clear student ID</b>${lost.map((s) => `<div class="row wrap lost" data-scan="${esc(s.id)}"><img src="${s.thumb}" alt="Scanned paper">${s.shaded ? `<span>Shaded ID ${String(s.shaded).padStart(5, '0')}</span>` : ''}<select data-in="assign"><option value="">Whose paper is this?</option>${(S.classes.has(cid) ? students(S.classes.get(cid)) : Array.from({ length: 80 }, (_, i) => ({ no: i + 1, name: 'Student no. ' + (i + 1) }))).map((x) => `<option value="${x.no}">${esc(x.name)}</option>`).join('')}</select><button class="link bad" data-act="delScan">Delete</button></div>`).join('')}</div>` : ''}
    <p class="sum"><b>${ok.length}</b> of ${rows.length} done · average <b>${avg.toFixed(1)}</b> of ${totalPoints(q)}</p>
    <table><thead><tr><th>No.</th><th>Student</th><th class="r">Score</th></tr></thead><tbody>${rows.map((s) => `<tr><td>${s.no}</td><td>${s.r ? `<a href="#/quiz/${q.id}/paper/${cid}/${s.no}">${esc(s.name)}</a>` : esc(s.name)}</td><td class="r">${!s.r ? '<span class="dim">No paper</span>' : done(s) ? `<b>${s.r.score}</b>` : `<span class="wait">${s.r.missing ? plural(s.r.missing, 'page') + ' missing' : s.r.pending + ' to check'}</span>`}</td></tr>`).join('')}</tbody></table>
    <h2>Put scores in the class record</h2><div class="row wrap rec"><label>Term <select data-in="rTerm">${[1, 2, 3].map((t) => `<option ${t === rec.term ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Goes to <select data-in="rComp">${REC.map(([k, n]) => `<option value="${k}" ${k === rec.comp ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    ${REC.find((r) => r[0] === rec.comp)[2] ? `<label>Column <select data-in="rNo">${Array.from({ length: REC.find((r) => r[0] === rec.comp)[2] }, (_, i) => `<option ${i + 1 === rec.no ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}</div>
    <div class="row wrap"><label class="btn ${ok.length && S.classes.has(cid) ? '' : 'off'}">Choose class record file<input type="file" id="record" hidden ${ok.length && S.classes.has(cid) ? '' : 'disabled'}></label><button class="quiet" data-act="csv">Save CSV</button></div>
    <p class="hint">Choose the Excel class record you download from markAhan+. ${plural(ok.length, 'finished score')} will be matched by student name, and scores already there are never replaced. Then open the new file in Excel, save it, and upload it to markAhan+ as usual.${filled ? ` Last done ${new Date(filled.at).toLocaleString()} (${plural(filled.n, 'score')}).` : ''}</p>
    <h2>Scanned papers</h2>${driveLine()}<button class="quiet" data-act="papers">Save papers as PDF</button>
    ${stats.length ? `<h2>Hardest items</h2><ul class="bars">${stats.slice(0, 5).map((x) => `<li><span>Item ${x.it.n}</span><meter min="0" max="1" value="${x.p}"></meter><b>${Math.round(x.p * 100)}% correct</b></li>`).join('')}</ul>` : ''}</section>`;
}

function paper(q, cid, no) {
  const r = result(q, cid, no); if (!r) { location.hash = `#/quiz/${q.id}/scores`; return; }
  view.innerHTML = head(esc(studentName(cid, no)), `#/quiz/${q.id}/scores`) + `<section class="pad"><p class="sum"><b>${r.score}</b> of ${r.total}${r.pending ? ` · ${r.pending} to check` : ''}</p>
    ${r.detail.map(({ item, scan, v }) => { const a = scan?.answers[item.i]; return `<div class="line" data-i="${item.i}" data-scan="${esc(scan?.id || '')}"><span class="num">${item.n}</span><div class="ans">${a?.lines ? cropImgs(a) : ''}<p><b>${esc(v.shown || (v.why === 'missing' ? 'Page not scanned' : v.why === 'unread' ? 'Not read yet' : 'Blank'))}</b> <span>Key: ${esc(item.key || 'none')}${v.why === 'teacher' ? ' · marked by you' : ''}</span></p></div>${a ? `<div class="row marks sm"><button data-act="mark" data-m="1" class="ok" aria-label="Correct" aria-pressed="${v.mark === 1}">✓</button><button data-act="mark" data-m="0" class="no" aria-label="Wrong" aria-pressed="${v.mark === 0}">✗</button></div>` : ''}</div>`; }).join('')}
    <div class="photos">${scansOf(q.id, cid).filter((s) => s.no === no).map((s) => `<canvas data-paper="${esc(s.id)}" role="img" aria-label="Page ${s.page}"></canvas>`).join('')}</div><button class="quiet bad" data-act="delPaper">Delete this paper</button></section>`;
  for (const c of view.querySelectorAll('[data-paper]')) drawPaper(c, q, S.scans.get(c.dataset.paper)).catch(() => {});
}

function classes() {
  view.innerHTML = head('Classes') + `<section class="pad"><div class="row between"><h2>Your classes</h2><button class="quiet" data-act="newClass">New class</button></div>${accountBox()}<details class="more"><summary>Other ways to add classes and IDs</summary><form class="note" id="portal"><b>Load with an app code</b><p>Use the app code and PIN of your Class Monitoring app. New students are added and printed student numbers never change.</p><div class="row wrap"><label>App code <input id="pCode" size="10" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD-2345"></label><label>PIN <input id="pPin" size="4" maxlength="4" inputmode="numeric" type="password" autocomplete="off"></label><button data-act="loadClasses" type="button">Load classes</button></div></form><div class="note"><b>markAhan+ ID numbers</b><p>Choose the ZipGrade import files (CSV) from your school folder. Each student keeps the same number, now as their markAhan+ ID. The files are read on this phone only.</p><label class="btn quiet">Choose ID files<input type="file" id="idFiles" accept=".csv,text/csv" multiple hidden></label><div id="idPick"></div></div></details>${S.classes.size ? `<ul class="list">${[...S.classes.values()].map((c) => `<li><a href="#/class/${c.id}"><b>${esc(c.name)}</b><span>${plural(students(c).length, 'student')}${c.subject ? ' · ' + esc(c.subject) : ''}</span></a></li>`).join('')}</ul>` : '<p class="empty">Add a class so sheets print with names and scores line up with your class record.</p>'}</section>`;
}
function classPage(c) {
  const all = students(c), withId = all.filter((s) => s.id), idsOnly = all.length > 0 && withId.length === all.length;
  const idList = (sex, label) => { const l = all.filter((s) => s.sex === sex); return `<div class="field"><span>${label} <small>${l.length}</small></span><ol class="idlist">${l.map((s) => `<li><span class="no">${s.no}</span><b>${esc(s.id)}</b></li>`).join('') || '<li class="muted">None</li>'}</ol></div>`; };
  const boxes = `<div class="two"><label class="field">Boys<textarea data-in="boys" rows="14" spellcheck="false">${esc(c.boys.join('\n'))}</textarea></label><label class="field">Girls<textarea data-in="girls" rows="14" spellcheck="false">${esc(c.girls.join('\n'))}</textarea></label></div>`;
  view.innerHTML = head(esc(c.name), '#/classes') + `<section class="pad"><label class="field">Section name<input data-in="cName" value="${esc(c.name)}"></label><label class="field">Subject<input data-in="cSubject" value="${esc(c.subject || '')}" placeholder="Science"></label>
    ${idsOnly ? `<p class="hint">All ${plural(all.length, 'student')} have a markAhan+ ID. Only the ID numbers show here. Boys are numbers 1 to 40 and girls 41 to 80, matching the class record rows.</p><div class="two">${idList('M', 'Boys')}${idList('F', 'Girls')}</div><details class="more"><summary>Edit the student list</summary><p class="hint">Names stay on this phone so sheets and scores line up with your class record. One name per line, in class record order.</p>${boxes}</details>`
    : `<p class="hint">Paste the names from your class record, one per line, in the same order. Boys are numbers 1 to 40 and girls 41 to 80, matching the class record rows.</p>
    ${all.length ? `<p class="hint">${withId.length} of ${plural(all.length, 'student')} have a markAhan+ ID.${withId.length ? ' Missing: ' + all.filter((s) => !s.id).map((s) => esc(s.name)).join('; ') : ''}</p>` : ''}${boxes}`}
    <button class="quiet bad" data-act="delClass">Delete class</button></section>`;
}
const accountBox = () => { const a = account(); return !a ? '<div class="note"><b>Your markAhan+ account</b><p>Log in to load your sections, students and markAhan+ ID numbers.</p><a class="btn" href="#/login">Log in with markAhan+</a></div>' : `<div class="note"><b>${esc(a.name)}</b><p>Logged in to markAhan+.${a.synced ? ` Classes updated ${esc(new Date(a.synced).toLocaleString())}.` : ''}</p><div class="row wrap"><button data-act="syncNow">Update classes</button><button class="quiet" data-act="logOut">Log out</button></div></div>`; };
function login() {
  view.innerHTML = head('Log in', '#/') + `<section class="pad"><ol class="steps"><li>Open the markAhan+ portal and log in with your usual username and password. <a class="btn quiet" target="_blank" rel="noopener" href="${CONFIG.portalPage}">Open markAhan+</a></li><li>In the portal, open <b>Scanned Papers</b> and tap <b>Get a code</b>.</li><li>Type the code here.</li></ol>
    <label class="field">One-time code<input id="linkCode" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD-2345"></label><button data-act="logIn">Log in</button><p class="hint">Your password stays in the portal. You need the internet only to log in and to update.</p></section>`;
}
async function useCode(code) {
  const r = await redeem(code);
  if (!await ask(`Log in as ${r.name}?`, 'Your classes will load on this phone. Scores, student names and links to scanned papers will show in this markAhan+ account. Paper photos are not sent to markAhan+.', 'Log in')) { r.refuse(); return; }
  await r.keep(); location.hash = '#/classes'; render(); await updateClasses(true);
}
async function updateClasses(tell) { // also runs by itself when the app opens
  if (!account() || !navigator.onLine) return;
  try { const r = await syncClasses(); if (tell || r.added) toast(`${plural(r.classes, 'class').replace('classs', 'classes')} from markAhan+${r.added ? `, ${plural(r.added, 'new student')}` : ''}.${r.full ? ` ${r.full} did not fit, because the class record holds 40 boys and 40 girls.` : ''}`); if (['classes', 'login'].includes(route[0])) render(true); }
  catch (e) { if (tell || e.login) toast(e.message, true); if (e.login) render(true); }
}
const takeLink = () => { const l = location.hash.match(/^#link=([A-Za-z0-9]{8})$/)?.[1]; if (l) history.replaceState(null, '', location.pathname + '#/login'); return l; }; // the portal's link carries the one-time code
const sendNow = () => { if (!cam && !busy) sendScores().catch((e) => { if (e.login) { toast(e.message, true); render(true); } }); };
// Google Drive backup: the teacher picks which Google account (DepEd or personal) gets the papers.
const DRIVE_EMAIL = 'snap-drive-email', DRIVE_WHO = 'snap-drive-who';
const driveEmail = () => localStorage.getItem(DRIVE_EMAIL) || '', driveWho = () => localStorage.getItem(DRIVE_WHO) || '';
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
function driveBox() {
  const who = driveWho();
  const pick = `<label class="field">Back up to this Google account<input type="email" id="driveEmail" data-in="driveEmail" value="${esc(driveEmail())}" placeholder="name@deped.gov.ph or name@gmail.com" autocomplete="email" autocapitalize="off" spellcheck="false"></label><p class="hint">Use your DepEd account or a personal Gmail, whichever you like. Google opens that account when you connect.</p>`;
  if (!driveSet()) return pick + '<p>Saving to Google Drive is not switched on in this copy of the app yet. Until then, use Save backup below, or save papers as a PDF from the Scores tab.</p>';
  if (driveOn()) return `<p class="drive-on"><b>Connected${who ? ': ' + esc(who) : ''}</b><br>New papers are saved by themselves for about an hour, then Google asks you to sign in again.</p><div class="row wrap"><button class="quiet" data-act="driveSwitch">Use another account</button><button class="quiet" data-act="driveOut">Disconnect</button></div>`;
  return pick + `<button data-act="driveIn">${who ? 'Connect again' : 'Connect my Google Drive'}</button>`;
}
// How much of the space the browser allows this app is used. This is not the whole phone,
// but the browser's allowance shrinks as the phone fills up, so it is a fair warning sign.
const mb = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(0.1, n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
const storageBox = () => navigator.storage?.estimate ? '<div class="store" id="store"><div class="store-bar"><i style="width:0"></i></div><p class="hint" id="storeT">Checking storage…</p></div>' : '';
async function showStorage() {
  const box = $('#store'); if (!box) return;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate(); if (!quota) throw 0;
    const pct = Math.min(1, usage / quota), left = Math.max(0, quota - usage), full = pct >= 0.8 || left < 300e6;
    box.classList.toggle('warn', full); box.classList.toggle('mid', !full && pct >= 0.5);
    $('i', box).style.width = Math.max(2, Math.round(pct * 100)) + '%';
    $('#storeT').innerHTML = `<b>${mb(usage)}</b> used of about ${mb(quota)} that this phone's browser allows markAhan+ Snap (${Math.round(pct * 100)}%).${full ? ' <b>Space is running low.</b> Back up to Google Drive so papers are safe, then remove old quizzes.' : ''}`;
    document.querySelector('#driveH .rec')?.toggleAttribute('hidden', !full);
  } catch { box.hidden = true; }
}
function settings() {
  view.innerHTML = head('Settings') + `<section class="pad"><h2>markAhan+</h2>${accountBox()}<h2 id="driveH">Your Google Drive <span class="tag rec" hidden>Recommended</span></h2>${storageBox()}<p class="hint">Scanned papers are saved on this phone and, when you connect it, in your own Google Drive, in a folder named markAhan+ Snap. The photos are never sent to the markAhan+ portal or its owner. The portal only gets scores and a link that opens the paper from your own Drive.</p>
    ${driveBox()}
    <h2>Handwriting reader</h2>${hasReader ? '<p>On this device. Works without internet.</p>' : `<p>Not on this device yet.</p><button data-act="getReader">Download reader (${READER_MB} MB)</button><progress id="dl" max="1" value="0" hidden></progress>`}
    <p class="hint">It reads English best and sometimes corrects a misspelled word by itself, so do not use it for spelling tests.</p>
    <h2>Backup</h2><p class="hint">Quizzes, classes and scans are kept only on this device. Save a backup often, or use one to move to another phone. The full-size paper photos are not in the backup, so save those to Google Drive or as a PDF.</p><div class="row wrap"><button class="quiet" data-act="backup">Save backup</button><label class="btn quiet">Restore backup<input type="file" id="restore" accept=".json,application/json" hidden></label></div>
    <h2>App on this phone</h2>${installed() ? '<p>Installed. It opens full screen from your home screen.</p>' : installEv ? '<p>Add markAhan+ Snap to your home screen so it opens like an app, full screen and offline.</p><button data-act="install">Install the app</button>' : isIOS ? '<p>To install on iPhone or iPad, open this page in Safari, tap the Share button, then Add to Home Screen.</p>' : '<p>To install, open your browser menu and choose Install app or Add to Home screen.</p>'}
    ${fsOK() ? `<div class="row wrap" style="margin-top:10px"><button class="quiet" data-act="fullscreen">${fsEl() ? 'Leave full screen' : 'Full screen'}</button></div><label class="check"><input type="checkbox" data-in="fsAuto" ${fsAuto() ? 'checked' : ''}> Always open in full screen</label>` : ''}
    <h2>Offline and updates</h2><p id="off">${navigator.serviceWorker?.controller ? 'Ready to use offline.' : 'Reload once while online to finish offline setup.'}</p><p class="hint">When the phone is online, the app checks for a new version by itself and shows a bar when one is ready.</p><button class="quiet" data-act="checkUpdate">Check for updates</button></section>`;
  showStorage();
}

function render(keep) {
  const y = scrollY; route = (location.hash || '#/').slice(2).split('/'); stopCamera();
  const [a, b, c, d, e] = route, q = S.quizzes.get(b);
  document.querySelectorAll('#nav a').forEach((l) => l.toggleAttribute('data-on', l.dataset.k === (a === 'quiz' ? '' : a === 'class' ? 'classes' : a)));
  if (a === 'quiz' && q) { if (c === 'paper') paper(q, d, +e); else ({ print: printTab, scan: scanTab, check: checkTab, scores: scoresTab }[c] || keyTab)(q); }
  else if (a === 'classes') classes(); else if (a === 'class' && S.classes.has(b)) classPage(S.classes.get(b)); else if (a === 'settings') settings(); else if (a === 'login') login(); else home();
  scrollTo(0, keep ? y : 0);
}

/* ---------- Scanning ---------- */
const PROBLEM = { noqr: 'No answer sheet found', code: 'The QR code is too blurry or too small. Take the picture closer', otherqr: 'This is not a markAhan+ Snap sheet', corners: 'Some black squares are hidden or cut off', geometry: 'The paper is too tilted', quiz: 'This sheet belongs to a quiz that is not on this device', old: 'This is an older sheet. Print this quiz again to scan it' };
function scaleTo(src, most) { const k = Math.min(1, most / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c; }
async function storeSheet(img, classId, replace, live) { // live: the camera picture the scanner is holding
  const f = live ? { ...live, map: true } : locate(img, allForms()); if (!f.map) return { error: PROBLEM[f.error] };
  const q = S.quizzes.get(f.meta.quizId); if (!q) return { error: PROBLEM.quiz };
  if (f.meta.code !== structureCode(q)) return { error: PROBLEM.old };
  const part = layoutForm(q, f.meta.v)?.[f.meta.page - 1], page = part?.fields; if (!page || part.h !== f.meta.h) return { error: PROBLEM.old };
  const got = live ? await take(page, !f.meta.no) : takeFrom(img, f, page, !f.meta.no);
  const shaded = f.meta.no ? 0 : got.no, own = f.meta.classId !== '0' && S.classes.has(f.meta.classId) ? f.meta.classId : classId, { cid, no } = f.meta.no ? { cid: own, no: f.meta.no } : whose(got.no, own); got.no = no; for (const x of Object.values(got.answers)) for (const o of [x, ...(x.lines || [])]) if (o.image?.g) o.image = toPicture(o.image);
  const id = scanId(q.id, cid, got.no, f.meta.page), name = studentName(cid, got.no);
  if (S.scans.has(id) && !replace) return { dup: true, name, quiz: q };
  const big = document.createElement('canvas'); big.width = got.flat.width; big.height = got.flat.height; big.getContext('2d').putImageData(got.flat, 0, 0); const c = scaleTo(big, 700);
  const old = S.scans.get(id)?.drive?.id, scan = { id, quizId: q.id, classId: cid, no: got.no, page: f.meta.page, at: Date.now(), answers: got.answers, thumb: c.toDataURL('image/jpeg', 0.6), photo: true, flat: true, v: f.meta.v, h: f.meta.h, ...(shaded && !no ? { shaded } : {}), ...(old ? { drive: { id: old, at: 0 } } : {}) };
  const blob = await new Promise((r) => big.toBlob(r, 'image/jpeg', 0.75));
  try { await putScan(scan, { blob, w: big.width, h: big.height }); } catch (e) { toast(e.message, true); throw e; }
  runQueue(); runDrive();
  const r = got.no ? result(q, cid, got.no) : null;
  return { name, quiz: q, scan, page: big, unknown: !got.no, text: !r ? `${shaded ? `ID ${String(shaded).padStart(5, '0')} is not in your classes` : 'the ID is not clear'}. Choose the student on the Scores tab` : r.missing ? `page ${f.meta.page} saved` : `${r.score} of ${r.total}${r.pending ? `, ${r.pending} to check` : ''}` };
}
// The straightened paper with its marks: green is right, red is wrong, orange still needs checking.
function drawMarks(c, q, scan) {
  if (!layoutForm(q, scan.v)) return; const x = c.getContext('2d'), k = c.width / geo(scan.v, scan.h).w; x.lineWidth = Math.max(2, k * 0.55);
  const ring = (b, col) => { x.strokeStyle = col; x.beginPath(); x.arc(b.x * k, b.y * k, 2.9 * k, 0, 7); x.stroke(); };
  for (const f of layoutForm(q, scan.v)?.[scan.page - 1]?.fields || []) {
    const v = markItem(f.item, scan), col = v.mark === null ? '#d97706' : v.mark ? '#15803d' : '#c81e1e', a = scan.answers[f.item.i];
    if (f.kind !== 'bubbles') { x.strokeStyle = col; for (const l of f.lines) x.strokeRect(l.x * k, l.y * k, l.w * k, l.h * k); continue; }
    const right = f.bubbles.find((b) => b.label === f.item.key); if (v.mark === 0 && right) ring(right, '#15803d');
    if (a?.pick >= 0) ring(f.bubbles[a.pick], col); else if (v.mark === null && right) ring(right, col);
  }
}
async function drawPaper(c, q, scan) {
  const p = await getPhoto(scan.id), b = await createImageBitmap(p ? p.blob : await (await fetch(scan.thumb)).blob());
  c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close(); if (scan.flat) drawMarks(c, q, scan);
}
function preview(o) {
  const box = $('#shot'); if (!box || !o.page) return; closePreview();
  drawMarks(o.page, o.quiz, o.scan); box.className = 'shot' + (cam ? '' : ' alone'); box.dataset.scan = o.scan.id;
  box.innerHTML = `<div class="row"><span><b>${esc(o.name)}</b><br>${esc(o.text)}</span></div><div class="pic"></div><div class="row"><button class="quiet" data-act="scanAgain">Scan again</button><button data-act="nextPaper">${cam ? 'Next paper' : 'Close'}</button></div>`;
  box.querySelector('.pic').append(o.page); o.page.onclick = () => { clearTimeout(preview.t); box.dataset.keep = '1'; };
  if (cam) preview.t = setTimeout(closePreview, 5000); // tapping the picture keeps it open
}
function closePreview() { clearTimeout(preview.t); const b = $('#shot'); if (b) { b.innerHTML = ''; b.className = ''; delete b.dataset.keep; } }
function logScan(o, label) {
  const l = $('#log'); if (!l) return; const li = document.createElement('li'); li.className = o.error ? 'bad' : o.dup || o.unknown ? 'warn' : '';
  li.textContent = o.error ? `${label || 'Photo'}: ${o.error}` : o.dup ? `${o.name}: already scanned` : `${o.name}: ${o.text}`; l.prepend(li);
}
let cam = null;
function stopCamera() { if (!cam) return; cam.on = false; cam.stream.getTracks().forEach((t) => t.stop()); cam = null; document.body.classList.remove('scanning'); $('.cam')?.classList.remove('live'); if (history.state?.cam) history.back(); const b = $('#camBtn'); if (b) { b.textContent = 'Start camera'; $('#video').hidden = true; $('#overlay').getContext('2d').clearRect(0, 0, 9999, 9999); closePreview(); } runQueue(); }
function beep(ok) { try { const a = (beep.a ||= new AudioContext()), o = a.createOscillator(), g = a.createGain(); o.frequency.value = ok ? 880 : 330; g.gain.setValueAtTime(0.12, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.18); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.2); } catch { /* silent */ } navigator.vibrate?.(ok ? 60 : [60, 60, 60]); }
async function startCamera() {
  if (cam) return stopCamera();
  if (!navigator.mediaDevices?.getUserMedia) return toast('The camera needs a secure (https) address. You can still choose photos.', true);
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 }, frameRate: { ideal: 30 } } }); }
  catch (e) { return toast(e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the browser settings for this page.' : 'No camera could be opened. You can still choose photos.', true); }
  const v = $('#video'); if (!v) { stream.getTracks().forEach((t) => t.stop()); return; }
  const me = (cam = { on: true, stream, locked: null }); closePreview(); v.srcObject = stream; v.hidden = false; await v.play(); $('#camBtn').textContent = 'Stop camera'; $('.cam').classList.add('live'); document.body.classList.add('scanning'); history.pushState({ cam: 1 }, ''); // the phone's Back button closes the camera
  const track = stream.getVideoTracks()[0], can = track.getCapabilities?.() || {}, modes = can.focusMode || [], set = (c) => track.applyConstraints({ advanced: [c] }).catch(() => {});
  if (modes.includes('continuous')) set({ focusMode: 'continuous' });
  // Asks the camera to focus again on one spot (0..1 across and down), then lets it keep focusing by itself.
  let focused = 0; me.focus = async (x, y) => {
    focused = Date.now(); if (!modes.includes('single-shot')) return;
    await set({ focusMode: 'single-shot', ...(can.pointsOfInterest !== undefined || navigator.mediaDevices.getSupportedConstraints().pointsOfInterest ? { pointsOfInterest: [{ x, y }] } : {}) });
    if (modes.includes('continuous')) setTimeout(() => { if (me.on && Date.now() - focused > 1400) set({ focusMode: 'continuous' }); }, 1500);
  };
  me.torch = (on) => set({ torch: on }); $('#torch').hidden = !can.torch;
  const refocus = (f) => { if (Date.now() - focused < 2500) return; const p = Object.values(f.points || {}), mid = (i, size) => (p.length ? p.reduce((t, q) => t + q[i], 0) / p.length / size : 0.5); me.focus(mid(0, f.w), mid(1, f.h)); };
  $('.cam .view').onclick = (e) => { if (!me.on || e.target.closest('#shot')) return; const b = v.getBoundingClientRect(), k = Math.min(b.width / v.videoWidth, b.height / v.videoHeight), at = (p, size, n) => Math.min(1, Math.max(0, (p - (size - n * k) / 2) / (n * k))); me.focus(at(e.clientX - b.left, b.width, v.videoWidth), at(e.clientY - b.top, b.height, v.videoHeight)); };
  const msg = $('#camMsg'), ov = $('#overlay'); let since = 0, empty = 0, tick = 0, soft = 0;
  const say = (t, c = '') => { if (msg.textContent !== t) msg.textContent = t; msg.className = c; };
  // If the phone cannot show this size smoothly, use a smaller picture.
  if (v.requestVideoFrameCallback) { let n = 0; const count = () => { n++; if (me.on) v.requestVideoFrameCallback(count); }; v.requestVideoFrameCallback(count); setTimeout(() => { const from = n; setTimeout(() => { if (me.on && !document.hidden && (n - from) / 2 < 14 && Math.max(v.videoWidth, v.videoHeight) > 1920) track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }).catch(() => {}); }, 2000); }, 1500); }
  const quizNow = curQuiz(), forms = allForms(), shape = formsOf(quizNow)[0] || (() => { const o = sheetOf(quizNow), a = arrange(quizNow, o.paper, o.copies, false) || arrange(quizNow, 'a4', 1, false); return [a.v, layoutForm(quizNow, a.v)[0].h]; })(), aim = makeAim(ov, () => me.on && $('#video') === v, geo(...shape)); aim({ w: v.videoWidth, h: v.videoHeight }); await openScanner(); let slip = 0, rest = 0, small = 0;
  while (me.on && $('#video') === v) {
    await new Promise((r) => setTimeout(r, rest)); rest = 40; if (!me.on || !v.videoWidth || $('#shot')?.dataset.keep) continue;
    let f; try { f = await look(v, { locked: !!me.locked, forms }); slip = 0; } catch (e) { if (++slip > 8) { stopCamera(); toast('The scanner stopped. Start the camera again.', true); return; } continue; }
    if (!me.on || $('#video') !== v) return; aim(f, f.at); const short = Math.min(f.w, f.h);
    if (f.same || f.resting) { rest = 15; empty = 0; continue; }
    if (f.moving) { rest = 8; empty = 0; since = Date.now(); small = f.wide < 0.5 ? small + 1 : 0; if (!me.locked) say(small > 4 ? 'Move closer until the squares reach the corner windows' : 'Hold still'); continue; }
    if (!f.meta) {
      if (++empty > 8) me.locked = null; if (me.locked) continue;
      if (f.error === 'code') { say(f.wide < 0.62 ? 'Move closer until the squares reach the corner windows' : 'Waiting on auto-focus'); if (++soft > 1) refocus(f); } else if (f.error !== 'noqr') say(PROBLEM[f.error] || 'Hold still'); else if (empty > 5) { say('Put the black squares in the four corner windows'); if (empty > 25) refocus(f); } continue;
    }
    empty = 0; const key = Object.values(f.meta).join() + ':' + f.no; if (key === me.locked) continue;
    const quiz = S.quizzes.get(f.meta.quizId);
    if (quiz && f.dots < 3.6 && f.dots * f.wmm < short * 0.62 && flatten(quiz).some((i) => isWritten(i.type))) { say('Move closer so the handwriting can be read'); continue; }
    if (f.sharp < (Date.now() - since > 1500 ? 0.24 : 0.36)) { say('Waiting on auto-focus'); if (++soft > 1) refocus(f); continue; } // a slightly soft picture is accepted after a moment
    let o; try { o = await storeSheet(null, $('#scanClass').value, $('#replace').checked, f); } catch { stopCamera(); return; }
    if (!me.on || $('#video') !== v) return;
    me.locked = key; soft = 0; beep(!o.error && !o.dup && !o.unknown); logScan(o, 'Sheet'); say(o.error || (o.dup ? `${o.name}: already scanned` : `${o.name}: ${o.text}. Next paper.`), o.error ? 'bad' : 'good'); preview(o);
  }
}
async function importPhotos(files) {
  const cid = $('#scanClass').value, rep = $('#replace').checked; let ok = 0, shown = null;
  for (const [i, f] of files.entries()) {
    const m = $('#camMsg'); if (m) m.textContent = `Reading photo ${i + 1} of ${files.length}`;
    try { const b = await createImageBitmap(f, { imageOrientation: 'from-image' }); let o = await storeSheet(scaleCanvas(b, b.width, b.height, 2600), cid, rep); if (o.error === PROBLEM.noqr || o.error === PROBLEM.code) o = await storeSheet(scaleCanvas(b, b.width, b.height, 1500), cid, rep); b.close(); if (!o.error) ok++; if (o.page) shown = o; logScan(o, f.name); } catch { logScan({ error: 'This photo could not be opened' }, f.name); }
    await new Promise((r) => setTimeout(r));
  }
  const m = $('#camMsg'); if (m) m.textContent = `${ok} of ${plural(files.length, 'photo')} read.`; if (shown) preview(shown);
}

/* ---------- Reading handwriting in the background ---------- */
let busy = false, redrawAt = 0;
async function runQueue() {
  if (busy || cam || !hasReader || readerError) return; busy = true; // waits while the camera is on, so scanning stays smooth
  try {
    for (let job; !cam && (job = nextJob());) {
      const [scan, line] = job, r = await readImage(line.image); line.text = r.text; line.conf = r.conf;
      if (S.scans.get(scan.id) === scan) await put('scans', scan);
      if (route[0] === 'quiz' && ['check', 'scores'].includes(route[2]) && Date.now() - redrawAt > 1500 && !document.activeElement?.matches('select,input')) { redrawAt = Date.now(); render(true); }
    }
  } catch (e) { readerError = e.message; }
  busy = false; if (route[0] === 'quiz' && ['check', 'scores', 'paper'].includes(route[2]) && !document.activeElement?.matches('select,input')) render(true);
}
function nextJob() { for (const s of S.scans.values()) for (const a of Object.values(s.answers)) if (a.lines && a.override === undefined) for (const l of a.lines) if (!l.blank && l.text === null) return [s, l]; return null; }

/* ---------- The teacher's own Google Drive ---------- */
let driving = false, driveError = '';
const unsaved = () => [...S.scans.values()].filter((s) => s.photo && !s.drive?.at);
function driveLine() {
  const n = unsaved().length, box = (t, bad) => `<div class="note ${bad ? 'bad' : ''}" id="drive">${t}</div>`;
  if (!driveSet() || ![...S.scans.values()].some((s) => s.photo)) return '<div id="drive"></div>';
  if (!n) return box('All scanned papers are in your Google Drive.');
  const here = `${plural(n, 'paper')} ${n === 1 ? 'is' : 'are'} only on this phone.`;
  if (!navigator.onLine) return box(`${here} Connect to the internet to save to your Google Drive.`);
  if (driveError) return box(`${esc(driveError)} ${here} <button class="link" data-act="driveIn">Try again</button>`, true);
  return driveOn() ? box(`Saving to your Google Drive. ${plural(n, 'paper')} left.`) : box(`${here} <button class="link" data-act="driveIn">Save to my Google Drive</button>`);
}
const showDrive = () => { const d = $('#drive'); if (d) d.outerHTML = driveLine(); };
async function runDrive() {
  if (driving || !driveSet() || !driveOn() || !navigator.onLine) return showDrive(); driving = true; driveError = '';
  try {
    for (let s; (s = unsaved()[0]);) {
      showDrive(); const at = s.id, photo = await getPhoto(at), q = S.quizzes.get(s.quizId), title = q?.title || 'Untitled quiz';
      if (!photo) { s.photo = false; await put('scans', s); continue; }
      const id = await savePaper({ id: s.drive?.id, tag: at, name: `${studentName(s.classId, s.no)} - page ${s.page}.jpg`, folderTag: `f:${s.quizId}:${s.classId}`, folderName: S.classes.has(s.classId) ? `${title} - ${S.classes.get(s.classId).name}` : title, blob: photo.blob });
      if (S.scans.get(s.id) === s) { s.drive = { id, at: s.id === at ? Date.now() : 0 }; await put('scans', s); } // given to a student meanwhile: save again under the right name
    }
  } catch (e) { driveError = e.signIn ? '' : navigator.onLine ? (e instanceof TypeError ? 'Google Drive could not be reached.' : e.message) : ''; }
  driving = false; showDrive();
}

/* ---------- markAhan+ class lists ---------- */
async function loadClasses(code, pin) {
  let j; try { j = await (await fetch(CONFIG.portal + '?cm_action=code', { method: 'POST', body: JSON.stringify({ c: code, pin }) })).json(); } catch { throw new Error('markAhan+ could not be reached. Check the internet connection and try again.'); }
  if (!j.ok) throw new Error(j.error || 'markAhan+ did not accept the code.');
  if (j.kind !== 'cm') throw new Error('That is not a Class Monitoring app code. Make one in markAhan+ under Class Monitoring.');
  let added = 0, full = 0; const list = JSON.parse(j.embed).classes || []; // only class names, subjects and student names are kept
  for (const x of list) {
    const c = [...S.classes.values()].find((k) => same(k.name, x.section) && same(k.subject, x.subject)) || { id: newId(4, S.classes), name: x.section, subject: x.subject, boys: [], girls: [] };
    const names = x.students.map((s) => ({ name: `${s.last}, ${s.first}`, sex: s.sex }));
    for (const p of pair(names, students(c))) if (p.none) { const l = p.s.sex === 'F' ? c.girls : c.boys; if (l.length < 40) { l.push(p.s.name); added++; } else full++; }
    await save('classes', c);
  }
  return `${plural(list.length, 'class').replace('classs', 'classes')} loaded, ${plural(added, 'new student')}.${full ? ` ${full} did not fit, because the class record holds 40 boys and 40 girls.` : ''}`;
}

/* ---------- Excel class record ---------- */
async function putInRecord(file) {
  const q = curQuiz(), cid = scoresTab.cid, c = S.classes.get(cid), rec = { term: 1, comp: 'WW', no: 1, ...(q.record || {}) }, list = students(c);
  const scores = rowsFor(q, cid).filter((s) => done(s) && list.some((x) => x.no === s.no)).map((s) => ({ name: s.name, sex: s.sex, score: s.r.score }));
  const r = await fillRecord(file, { term: rec.term, comp: rec.comp, no: rec.no, hps: totalPoints(q), scores }), { section = '', subject = '', grade = '' } = r.info, lines = [];
  if (section && !same(c.name, section) && !same(c.name, (grade.match(/\d+/) || [''])[0] + section)) lines.push(`Check the file: it is for ${section}, but this class is ${c.name}.`);
  if (subject && c.subject && !same(subject, c.subject)) lines.push(`Check the file: its subject is ${subject}, but this class is ${c.subject}.`);
  lines.push(`${plural(r.written, 'score')} will go in Term ${rec.term}, column ${r.col}.`); if (r.already) lines.push(`${plural(r.already, 'score')} already there.`);
  if (r.problems.length) lines.push('', 'Not written:', ...r.problems);
  if (!r.file) return ask('Nothing to add', lines.filter((l) => !/^0 scores will/.test(l)).join('\n'), 'OK');
  if (!await ask('Save the class record?', lines.join('\n') + '\n\nYour original file is not changed. Open the new file in Excel and save it before you upload it to markAhan+, so the grades are computed.', 'Save file')) return;
  saveFile(r.file, file.name.replace(/(\.xls[xm])?$/i, (e) => ` (scores added)${e || '.xlsm'}`)); await setKV('filled:' + q.id + ':' + cid, { at: Date.now(), n: r.written }); render(true);
}

/* ---------- Actions ---------- */
let idList = [];
const curQuiz = () => S.quizzes.get(route[1]);
const setMark = (scan, i, m) => { scan.answers[i].override = m; return save('scans', scan); };
const acts = {
  async newQuiz() { const q = { id: newId(5, S.quizzes), title: '', made: Date.now(), sections: [{ type: 'mc', choices: 4, points: 1, items: Array.from({ length: 10 }, () => ({ key: '' })) }] }; await save('quizzes', q); location.hash = `#/quiz/${q.id}/key`; },
  async copyQuiz() { const q = structuredClone(curQuiz()); q.id = newId(5, S.quizzes); q.title = (q.title || 'Untitled quiz') + ' (copy)'; q.made = Date.now(); await save('quizzes', q); location.hash = `#/quiz/${q.id}/key`; },
  async delQuiz() { const q = curQuiz(), sc = scansOf(q.id); if (!await ask('Delete this quiz?', `This removes the quiz and ${plural(sc.length, 'scanned page')} from this device. It cannot be undone.`, 'Delete quiz')) return; for (const s of sc) await dropScan(s.id); await drop('quizzes', q.id); location.hash = '#/'; },
  async addSection(b) { const q = curQuiz(), t = b.dataset.t; q.sections.push({ type: t, choices: t === 'tf' ? 2 : 4, points: t === 'sentence' ? 2 : 1, items: Array.from({ length: isWritten(t) ? 5 : 10 }, () => ({ key: '' })) }); await save('quizzes', q); render(true); },
  async delSection(b) { const q = curQuiz(), i = +b.closest('.sec').dataset.si; if (q.sections[i].items.some((x) => x.key) && !await ask('Remove these items?', 'Their answers will be removed too.', 'Remove')) return; q.sections.splice(i, 1); await save('quizzes', q); render(true); },
  async setKey(b) { const q = curQuiz(), it = q.sections[b.closest('.sec').dataset.si].items[b.closest('li').dataset.ii]; it.key = it.key === b.dataset.l ? '' : b.dataset.l; for (const x of b.parentElement.querySelectorAll('.bub')) x.setAttribute('aria-pressed', x.dataset.l === it.key); await save('quizzes', q); },
  async pdf() {
    const q = curQuiz(), cls = printOpt.kind === 'each' ? S.classes.get(printOpt.classId) : null, o = sheetOf(q), a = arrange(q, o.paper, o.copies, printOpt.kind === 'each'), forms = a ? makeForms(q, a, cls) : []; if (!forms.length) return toast('This class has no students yet.', true);
    q.prints = [...(q.prints || []).filter((v) => v !== a.v), a.v].slice(-6); await save('quizzes', q); // so the scanner knows this shape
    saveFile(toPDF(onPaper(forms, o.paper, a)), `${safeName(q.title)}${cls ? ' - ' + safeName(cls.name) : ''}.pdf`);
  },
  camera: startCamera,
  nextPaper: closePreview,
  torch(b) { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Light on' : 'Light'; cam?.torch(on); },
  async scanAgain(b) { const id = b.closest('[data-scan]').dataset.scan; await dropScan(id); if (cam) cam.locked = null; closePreview(); $('#camMsg').textContent = 'Put the black squares in the four corner windows'; $('#camMsg').className = ''; $('#log li')?.remove(); showDrive(); },
  async mark(b) { const box = b.closest('[data-scan]'), scan = S.scans.get(box.dataset.scan), i = +b.closest('[data-i]').dataset.i; await setMark(scan, i, +b.dataset.m); render(true); },
  async acceptAll(b) { const i = +b.closest('[data-i]').dataset.i, g = toCheck(curQuiz()).groups.find((x) => x[0].item.i === i) || []; for (const x of g) if (x.v.suggest !== undefined) await setMark(x.scan, i, x.v.suggest); render(true); },
  async delScan(b) { if (!await ask('Delete this scan?', 'You can scan the paper again later.', 'Delete')) return; await dropScan(b.closest('[data-scan]').dataset.scan); render(true); },
  async delPaper() { const [, q, , c, n] = route; if (!await ask('Delete this paper?', 'The scan and the marks you gave are removed. You can scan it again.', 'Delete')) return; for (const s of scansOf(q, c)) if (s.no === +n) await dropScan(s.id); location.hash = `#/quiz/${q}/scores`; },
  csv() { const q = curQuiz(), items = flatten(q), cell = (v) => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }; const lines = [['No.', 'markAhan+ ID', 'Student', 'Score', 'Out of', 'Status', ...items.map((i) => 'Item ' + i.n)], ...rowsFor(q, scoresTab.cid).map((s) => [s.no, s.id || '', s.name, done(s) ? s.r.score : '', totalPoints(q), !s.r ? 'No paper' : done(s) ? 'Done' : 'To check', ...items.map((i) => (s.r ? s.r.detail[i.i].v.shown : ''))])]; saveFile(new Blob(['\ufeff' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }), `${safeName(q.title)} scores.csv`); },
  async logIn(b) { const c = $('#linkCode').value.replace(/[^a-z0-9]/gi, ''); if (c.length !== 8) return toast('Type the 8-character code from the portal.', true); b.disabled = true; try { await useCode(c); } finally { b.disabled = false; } },
  async logOut() { if (!await ask('Log out of markAhan+?', 'Classes, quizzes and scans stay on this phone.', 'Log out')) return; await logOut(); render(true); },
  async syncNow(b) { if (!navigator.onLine) return toast('Connect to the internet first.', true); b.disabled = true; await updateClasses(true); b.disabled = false; },
  checkUpdate(b) { checkUpdate(b); },
  async install() {
    if (installEv) { const e = installEv; installEv = null; e.prompt(); const r = await e.userChoice.catch(() => ({})); if (r.outcome !== 'accepted') installEv = e; appState(); if (route[0] === 'settings') render(true); return; }
    if (isIOS) { const d = $('#ask'); d.innerHTML = '<form method="dialog"><h2>Install markAhan+ Snap</h2><p>Open this page in Safari, tap the Share button at the bottom, then choose Add to Home Screen. The app then opens from your home screen without the browser bars.</p><div class="row end"><button value="ok">OK</button></div></form>'; d.showModal(); return; }
    toast('Open your browser menu and choose Install app or Add to Home screen.');
  },
  async fullscreen() { if (fsEl()) { await fsOff(); } else { await fsOn(); } fsTried = true; appState(); if (route[0] === 'settings') render(true); },
  driveIn() {
    if (driveOn()) return runDrive(); if (!navigator.onLine) return toast('Connect to the internet first.', true);
    const f = $('#driveEmail'), e = (f ? f.value : driveEmail()).trim();
    if (f && e && !okEmail(e)) { f.focus(); return toast('Check the email address.', true); }
    if (f) localStorage.setItem(DRIVE_EMAIL, e);
    signIn(location.hash || '#/', e || driveWho());
  },
  driveSwitch() { driveOff(); localStorage.removeItem(DRIVE_WHO); location.hash = '#/settings'; render(true); setTimeout(() => $('#driveEmail')?.focus(), 50); },
  driveOut() { driveOff(); localStorage.removeItem(DRIVE_WHO); render(true); },
  async loadClasses(b) { const code = $('#pCode').value.trim(), pin = $('#pPin').value.trim(); if (code.replace(/[^a-z0-9]/gi, '').length !== 8 || !/^\d{4}$/.test(pin)) return toast('Enter the 8-character app code and the 4-digit PIN.', true); b.disabled = true; b.textContent = 'Loading'; try { toast(await loadClasses(code, pin)); render(true); } finally { b.disabled = false; b.textContent = 'Load classes'; } },
  async papers() { const q = curQuiz(), cid = scoresTab.cid, list = scansOf(q.id, cid).filter((s) => s.photo).sort((a, b) => a.no - b.no || a.page - b.page), pages = []; for (const s of list) { const p = await getPhoto(s.id); if (p) pages.push({ ...p, label: `${studentName(cid, s.no)}   page ${s.page}` }); } if (!pages.length) return toast('No paper photos are kept for these scans.', true); saveFile(papersPDF(pages), `${safeName(q.title)}${S.classes.has(cid) ? ' - ' + safeName(S.classes.get(cid).name) : ''} papers.pdf`, true); },
  async useIds() { const pick = [...document.querySelectorAll('#idPick input:checked')].map((x) => idList[+x.value]); if (!pick.length) return toast('Tick at least one section.', true); const r = addIds(pick, S.classes, (n) => newId(n, S.classes)); for (const c of r.changed) await save('classes', c); render(true); toast(`${plural(r.matched, 'ID')} added.${r.left.length ? ` No match for: ${r.left.join('; ')}` : ''}`, r.left.length > 0); },
  async newClass() { const c = { id: newId(4, S.classes), name: 'New class', subject: '', boys: [], girls: [] }; await save('classes', c); location.hash = '#/class/' + c.id; },
  async delClass() { const c = S.classes.get(route[1]); if (!await ask('Delete this class?', 'The student list is removed. Scanned papers stay, but show numbers instead of names.', 'Delete class')) return; await drop('classes', c.id); location.hash = '#/classes'; },
  async getReader(b) { const p = $('#dl'); b.disabled = true; p.hidden = false; try { await downloadReader((v) => { p.value = v; }); hasReader = await readerReady(); readerError = ''; toast('Handwriting reader is ready.'); render(true); runQueue(); } catch (e) { b.disabled = false; p.hidden = true; toast(e.message || 'Download failed. Try again on Wi-Fi.', true); } },
  retryReader() { readerError = ''; render(true); runQueue(); },
  backup() { const o = { app: 'markahan-scan', v: 1, quizzes: [...S.quizzes.values()], classes: [...S.classes.values()], scans: [...S.scans.values()] }; saveFile(new Blob([JSON.stringify(o)], { type: 'application/json' }), `markahan-scan-backup-${new Date().toISOString().slice(0, 10)}.json`); },
};
const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v) || a));
const inputs = {
  driveEmail: (e) => { localStorage.setItem(DRIVE_EMAIL, e.value.trim()); },
  fsAuto: (e) => { localStorage.setItem('snap-fullscreen', e.checked ? '1' : '0'); },
  title: (e, q) => { q.title = e.value; $('.top h1').textContent = e.value || 'Untitled quiz'; return save('quizzes', q); },
  answer: (e, q) => { q.sections[e.closest('.sec').dataset.si].items[e.closest('li').dataset.ii].key = e.value; return save('quizzes', q); },
  points: (e, q) => { q.sections[e.closest('.sec').dataset.si].points = clampInt(e.value, 1, 50); return save('quizzes', q); },
};
const names = (v) => { const l = v.split(/\r?\n/).map((s) => s.replace(/\t+/g, ' ').trim()); while (l.length && !l[l.length - 1]) l.pop(); return l; };
const record = (k, num) => async (e, q) => { q.record = { term: 1, comp: 'WW', no: 1, ...(q.record || {}), [k]: num ? +e.value : e.value, ...(k === 'comp' ? { no: 1 } : {}) }; await save('quizzes', q); render(true); };
const changes = {
  async count(e, q) { const s = q.sections[e.closest('.sec').dataset.si], n = clampInt(e.value, 1, 100); while (s.items.length < n) s.items.push({ key: '' }); s.items.length = n; await save('quizzes', q); render(true); },
  async choices(e, q) { const s = q.sections[e.closest('.sec').dataset.si]; s.choices = +e.value; for (const it of s.items) if (it.key && 'ABCDE'.indexOf(it.key) >= s.choices) it.key = ''; await save('quizzes', q); render(true); },
  points(e) { e.value = clampInt(e.value, 1, 50); },
  pClass(e) { printOpt.classId = e.value; render(true); }, pKind(e) { printOpt.kind = e.value; render(true); },
  async pPaper(e, q) { q.sheet = { ...(q.sheet || {}), paper: e.value }; await save('quizzes', q); render(true); },
  async pCopies(e, q) { const n = sheetOf(q).copies; printOpt.custom = e.value === '0'; q.sheet = { paper: sheetOf(q).paper, copies: e.value === 'auto' ? 0 : +e.value || n }; await save('quizzes', q); render(true); },
  async pCustom(e, q) { q.sheet = { paper: sheetOf(q).paper, copies: clampInt(e.value, 1, 20) }; await save('quizzes', q); render(true); },
  scanClass: (e, q) => setKV('scanClass:' + q.id, e.value), sClass(e) { scoresTab.cid = e.value; render(true); },
  async assign(e, q) { const s = S.scans.get(e.closest('[data-scan]').dataset.scan), no = +e.value; if (!no) return; const id = scanId(q.id, s.classId, no, s.page); if (S.scans.has(id)) { e.value = ''; return toast(`${studentName(s.classId, no)} already has this page scanned.`, true); } await moveScan(s, id, no); if (s.drive) { s.drive.at = 0; await save('scans', s); } render(true); runDrive(); },
  rTerm: record('term', true), rComp: record('comp'), rNo: record('no', true),
  async cName(e) { const c = S.classes.get(route[1]); c.name = e.value.trim() || 'New class'; await save('classes', c); $('.top h1').textContent = c.name; }, async cSubject(e) { const c = S.classes.get(route[1]); c.subject = e.value.trim(); await save('classes', c); },
  async boys(e) { await roster(e, 'boys'); }, async girls(e) { await roster(e, 'girls'); },
};
async function roster(e, k) { const c = S.classes.get(route[1]), l = names(e.value); if (l.length > 40) toast('Only the first 40 names fit the class record.', true); c[k] = l.slice(0, 40); await save('classes', c); }

document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) Promise.resolve(acts[b.dataset.act](b)).catch((x) => { console.error(x); toast(x.message || 'Something went wrong.', true); }); });
document.addEventListener('input', (e) => { const h = inputs[e.target.dataset?.in]; if (h) h(e.target, curQuiz()); });
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'photos') { stopCamera(); const f = [...t.files]; t.value = ''; await importPhotos(f); return; }
  if (t.id === 'idFiles') { const f = [...t.files]; t.value = ''; try { idList = readIds(await Promise.all(f.map((x) => x.text()))); $('#idPick').innerHTML = `<p>${plural(idList.reduce((n, s) => n + s.people.length, 0), 'student')} found. Which sections do you teach?</p>${idList.map((s, i) => `<label class="inline"><input type="checkbox" value="${i}" ${[...S.classes.values()].some((c) => s.fits(c.name)) ? 'checked' : ''}> ${esc(s.name)} (${s.people.length})</label>`).join('')}<button data-act="useIds">Add these IDs</button>`; } catch (x) { toast(x.message, true); } return; }
  if (t.id === 'record') { const f = t.files[0]; t.value = ''; if (f) await putInRecord(f).catch((x) => { console.error(x); toast(x.message, true); }); return; }
  if (t.id === 'restore') { try { const o = JSON.parse(await t.files[0].text()); if (o.app !== 'markahan-scan') throw 0; if (await ask('Restore this backup?', `It adds ${plural(o.quizzes.length, 'quiz').replace('quizs', 'quizzes')}, ${plural(o.classes.length, 'class').replace('classs', 'classes')} and ${plural(o.scans.length, 'scan')}. Items with the same ID are replaced by the backup.`, 'Restore')) { for (const k of ['quizzes', 'classes', 'scans']) for (const x of o[k]) await save(k, x); toast('Backup restored.'); runQueue(); } } catch { toast('That file is not a markAhan Scan backup.', true); } t.value = ''; return; }
  const h = changes[t.dataset?.in]; if (h) h(t, curQuiz());
});
addEventListener('popstate', () => { if (cam && !history.state?.cam) stopCamera(); }); addEventListener('hashchange', () => { const l = takeLink(); render(); if (l) useCode(l).catch((e) => toast(e.message, true)); }); addEventListener('online', () => { runDrive(); updateClasses(); }); addEventListener('offline', showDrive); document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });

const signed = finishSignIn(); await openStore(); hasReader = await readerReady().catch(() => false); const link = takeLink(); render(); runQueue(); runDrive(); setInterval(sendNow, 8000); if (link) useCode(link).catch((e) => toast(e.message, true)); else updateClasses(); if (signed) toast(signed.error || 'Google Drive is connected.', !!signed.error); if (signed?.ok) driveUser().then((u) => { if (u.emailAddress) { localStorage.setItem(DRIVE_WHO, u.emailAddress); const want = driveEmail(); if (want && want.toLowerCase() !== u.emailAddress.toLowerCase()) toast(`Connected as ${u.emailAddress}, not ${want}.`, true); if (route[0] === 'settings') render(true); } }).catch(() => {});
/* ---------- Online pill and app updates ---------- */
const netState = () => document.body.classList.toggle('online', navigator.onLine); netState(); addEventListener('online', netState); addEventListener('offline', netState);
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; appState(); if (route[0] === 'settings') render(true); });
addEventListener('appinstalled', () => { installEv = null; appState(); toast('markAhan+ Snap is on your home screen.'); if (route[0] === 'settings') render(true); });
['fullscreenchange', 'webkitfullscreenchange'].forEach((t) => document.addEventListener(t, () => { appState(); if (route[0] === 'settings') render(true); }));
// Phones: go full screen on the first tap, since browsers only allow it after a tap.
document.addEventListener('click', (e) => { if (fsTried || !fsAuto() || fsEl() || !fsOK() || !matchMedia('(pointer: coarse)').matches || e.target.closest('[data-act="fullscreen"],[data-act="install"],input[type="file"],label.btn,select,dialog')) return; fsTried = true; fsOn().then(appState); }, true);
appState();
let swReg = null, hadSW = !!navigator.serviceWorker?.controller, updShown = false;
function showUpdate(ready) {
  const u = $('#upd'); if (!u) return; u.hidden = false; u.classList.toggle('ready', ready);
  $('#updT').textContent = ready ? 'A new version of markAhan+ Snap is ready.' : 'Downloading a new version of markAhan+ Snap…'; $('#updGo').hidden = !ready;
}
async function checkUpdate(b) {
  if (!swReg) return b && toast('Updates work after the app is set up for offline use. Reload once while online.', true);
  if (!navigator.onLine) return b && toast('Connect to the internet first.', true);
  if (b) b.disabled = true;
  try { await swReg.update(); if (b) toast(swReg.installing || swReg.waiting || updShown ? 'A new version is coming. Tap Update now when the bar shows.' : 'You have the latest version.'); }
  catch { if (b) toast('Could not check for updates right now.', true); }
  if (b) b.disabled = false;
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then((r) => {
    swReg = r;
    r.addEventListener('updatefound', () => { if (hadSW) showUpdate(false); });
    checkUpdate(); addEventListener('online', () => checkUpdate()); setInterval(() => checkUpdate(), 30 * 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW) { updShown = true; showUpdate(true); } hadSW = true; });
}
$('#updGo')?.addEventListener('click', () => { if (cam) stopCamera(); location.reload(); });
$('#updX')?.addEventListener('click', () => { $('#upd').hidden = true; });
export { storeSheet, runDrive, S };
