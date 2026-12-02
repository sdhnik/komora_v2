// Вікно вибору файлу Google (Picker): так людина показує Коморі таблицю, якою з нею поділились.
// З дозволом drive.file це єдиний спосіб отримати доступ до чужої таблиці.

import { GOOGLE } from './config.js';

let pickerPromise = null;

function loadPicker() {
  if (window.google?.picker) return Promise.resolve();
  if (!pickerPromise) {
    pickerPromise = new Promise((resolve, reject) => {
      const done = () => window.gapi.load('picker', { callback: resolve, onerror: reject });
      if (window.gapi) { done(); return; }
      const s = document.createElement('script');
      s.src = 'https://apis.google.com/js/api.js';
      s.async = true;
      s.onload = done;
      s.onerror = () => { pickerPromise = null; reject(new Error('Не вдалося відкрити вибір файлу Google')); };
      document.head.appendChild(s);
    });
  }
  return pickerPromise;
}

/** Показати таблиці, якими поділились з людиною. Повертає { id, name } або null (скасовано). */
export async function pickSharedSheet(token) {
  await loadPicker();
  const { picker } = window.google;
  return new Promise((resolve) => {
    // Без пошукового запиту: пошук у вікні Google іноді ховає файли, якими поділились.
    const shared = new picker.DocsView(picker.ViewId.SPREADSHEETS)
      .setOwnedByMe(false)
      .setMode(picker.DocsViewMode.LIST)
      .setLabel('Поділились зі мною');
    const mine = new picker.DocsView(picker.ViewId.SPREADSHEETS)
      .setOwnedByMe(true)
      .setMode(picker.DocsViewMode.LIST)
      .setLabel('Мої');
    new picker.PickerBuilder()
      .addView(shared)
      .addView(mine)
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE.apiKey)
      .setAppId(GOOGLE.appId)
      .setLocale('uk')
      .setTitle('Таблиця «Комора». Немає в списку? Спершу відкрийте її з листа Google')
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          const doc = data.docs?.[0];
          resolve(doc ? { id: doc.id, name: doc.name } : null);
        } else if (data.action === picker.Action.CANCEL) {
          resolve(null);
        }
      })
      .build()
      .setVisible(true);
  });
}
