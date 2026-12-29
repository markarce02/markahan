// Saves paper photos from this device straight to the signed-in teacher's own Google Drive.
// Nothing passes through the markAhan+ script or its owner's account. The permission asked for
// (drive.file) only covers files this app made, so it cannot see the rest of the teacher's Drive.
import { CONFIG } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com';
const TOKEN = 'mkscan-token', STATE = 'mkscan-state';
export const driveSet = () => !!CONFIG.googleClientId;
const token = () => { try { const t = JSON.parse(sessionStorage.getItem(TOKEN)); return t && t.until > Date.now() ? t.value : null; } catch { return null; } };
export const driveOn = () => !!token();
export const driveOff = () => sessionStorage.removeItem(TOKEN);

export function signIn(back, hint) {
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(STATE, JSON.stringify({ state, back, at: Date.now() }));
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: CONFIG.googleClientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, ...(hint ? { login_hint: hint } : { prompt: 'select_account' }) }));
}
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

/** Called once at start: takes the answer Google puts after the # and removes it from the address. */
export function finishSignIn() {
  const p = new URLSearchParams(location.hash.slice(1)); if (!p.has('state') || !(p.has('access_token') || p.has('error'))) return null;
  let s = null; try { s = JSON.parse(localStorage.getItem(STATE)); } catch { /* none */ } localStorage.removeItem(STATE);
  history.replaceState(null, '', location.pathname + (s?.back || '#/'));
  if (!s || s.state !== p.get('state') || Date.now() - s.at > 9e5) return { error: 'The Google sign-in did not match this app. Please try again.' };
  if (p.has('error')) return { error: p.get('error') === 'access_denied' ? 'Google Drive was not connected.' : 'Google did not allow the sign-in: ' + p.get('error') };
  if (!(p.get('scope') || '').split(' ').includes(SCOPE)) return { error: 'The box that allows saving to Google Drive was not ticked. Please try again.' };
  sessionStorage.setItem(TOKEN, JSON.stringify({ value: p.get('access_token'), until: Date.now() + (Number(p.get('expires_in')) - 60) * 1000 }));
  return { ok: true };
}

async function call(path, o = {}) {
  const t = token(); if (!t) throw Object.assign(new Error('Sign in to Google again to keep saving.'), { signIn: true });
  const r = await fetch(API + path, { ...o, headers: { Authorization: 'Bearer ' + t, ...o.headers } });
  if (r.status === 401) { driveOff(); throw Object.assign(new Error('Sign in to Google again to keep saving.'), { signIn: true }); }
  if (r.ok) return r.json();
  let why = ''; try { const e = (await r.json()).error; why = e.errors?.[0]?.reason || e.status || ''; } catch { /* no detail */ }
  throw Object.assign(new Error(why === 'storageQuotaExceeded' ? 'Your Google Drive is full. The papers are still on this phone.' : `Google Drive did not save the paper (${r.status}${why ? ' ' + why : ''}).`), { status: r.status });
}
const quote = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const find = async (tag) => (await call('/drive/v3/files?' + new URLSearchParams({ q: `appProperties has { key='mkscan' and value=${quote(tag)} } and trashed=false`, fields: 'files(id)', pageSize: '1' }))).files[0]?.id;

const folders = new Map();
async function folder(tag, name, parent) {
  if (folders.has(tag)) return folders.get(tag);
  const id = await find(tag) || (await call('/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: { mkscan: tag }, ...(parent ? { parents: [parent] } : {}) }) })).id;
  folders.set(tag, id); return id;
}
function send(id, meta, blob) {
  const b = 'mkscan' + Math.random().toString(36).slice(2), body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: image/jpeg\r\n\r\n`, blob, `\r\n--${b}--`]);
  return call(`/upload/drive/v3/files${id ? '/' + encodeURIComponent(id) : ''}?uploadType=multipart&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
}
/** Saves one paper and returns its Drive file ID. Saving the same paper again replaces the earlier file. */
export async function savePaper({ id, tag, name, folderTag, folderName, blob }) {
  if (id) try { return (await send(id, { name, appProperties: { mkscan: tag } }, blob)).id; } catch (e) { if (e.status !== 404) throw e; }
  for (let again = false; ; again = true) {
    try {
      const old = await find(tag); if (old) return (await send(old, { name }, blob)).id;
      const into = await folder(folderTag, folderName, await folder('root', 'markAhan+ Snap'));
      return (await send(null, { name, parents: [into], appProperties: { mkscan: tag } }, blob)).id;
    } catch (e) { if (e.status !== 404 || again) throw e; folders.clear(); } // the folder was deleted meanwhile
  }
}

/** The Google account that is connected now, read from Drive itself. */
export async function driveUser() { const r = await call('/drive/v3/about?fields=user(emailAddress,displayName)'); return r.user || {}; }
