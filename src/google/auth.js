// Вхід через Google Identity Services (токен доступу на ~1 годину, без сервера).
// Токен живе в пам'яті та в IndexedDB, щоб після перезапуску протягом години не питати знову.
// Нове вікно Google можна відкрити лише після дотику користувача, тому фонова синхронізація
// з простроченим токеном не відкриває вікно, а просить натиснути кнопку.

import { GOOGLE, SCOPES, DRIVE_SCOPE } from './config.js';
import { getMeta, setMeta } from '../db.js';

export class AuthNeeded extends Error {
  constructor(message = 'Потрібно увійти в Google') { super(message); this.name = 'AuthNeeded'; }
}

let mem = null; // { token, expiresAt }
let gisPromise = null;

/** Завантажити скрипт Google заздалегідь: requestAccessToken має викликатись одразу після дотику. */
export function loadGis() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve(window.google);
      s.onerror = () => { gisPromise = null; reject(new Error('Не вдалося завантажити вхід Google. Перевірте інтернет')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

/** Підняти збережений токен (при старті програми). */
export async function restoreToken() {
  const t = await getMeta('gtoken');
  if (t && t.expiresAt > Date.now() + 60000) mem = t;
}

const valid = () => (mem && mem.expiresAt > Date.now() + 60000 ? mem.token : null);

/**
 * Токен доступу. interactive — лише з обробника дотику: може відкрити вікно Google.
 * hint — пошта, щоб Google не питав, який акаунт. consent — показати екран дозволів.
 */
export function getToken({ interactive = false, hint = '', consent = false } = {}) {
  const t = !consent && valid();
  if (t) return Promise.resolve(t);
  if (!interactive) return Promise.reject(new AuthNeeded());
  const google = window.google;
  if (!google?.accounts?.oauth2) {
    loadGis();
    return Promise.reject(new Error('Вхід Google ще завантажується, спробуйте за мить'));
  }
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE.clientId,
      scope: SCOPES,
      prompt: consent ? 'consent' : '',
      login_hint: hint || undefined,
      callback: async (r) => {
        if (r.error) { reject(new Error('Google не дав доступ')); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) {
          reject(new Error('Потрібен дозвіл «файли Google Drive, створені Коморою». Увійдіть ще раз і залиште галочку'));
          return;
        }
        mem = { token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        await setMeta('gtoken', mem);
        resolve(mem.token);
      },
      error_callback: (e) => reject(new Error(e?.type === 'popup_closed' ? 'Вхід скасовано' : e?.type === 'popup_failed_to_open' ? 'Браузер заблокував вікно Google' : 'Не вдалося увійти')),
    });
    client.requestAccessToken();
  });
}

/** Токен прострочено (Google відповів 401) — забути його. */
export async function dropToken() {
  mem = null;
  await setMeta('gtoken', null);
}

/** Вийти: відкликати доступ і забути токен. */
export async function signOut() {
  const t = mem?.token;
  await dropToken();
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t, () => {});
}

/** Пошта й ім'я користувача. */
export async function fetchProfile(token, fetchFn = fetch) {
  const res = await fetchFn('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new AuthNeeded();
  if (!res.ok) throw new Error('Не вдалося отримати профіль Google');
  const p = await res.json();
  return { email: p.email || '', name: p.given_name || p.name || '' };
}
