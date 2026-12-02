// Таблиця «Комора» в Google Drive користувача через Sheets і Drive API.
// Дозвіл drive.file: програма бачить лише файли, які створила сама (або які їй показали у вікні вибору).

export const PRODUCT_COLS = ['id', 'name', 'icon', 'packType', 'packSize', 'unit', 'daysPerPack', 'perWeek', 'storage', 'shelfLifeDays', 'archived', 'deleted', 'updatedAt'];
export const EVENT_COLS = ['id', 'date', 'productId', 'type', 'value', 'createdAt', 'seq', 'by'];
const P_END = String.fromCharCode(64 + PRODUCT_COLS.length); // M
const E_END = String.fromCharCode(64 + EVENT_COLS.length); // H

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const MARK = { key: 'komora', value: 'v2' }; // позначка нашої таблиці (appProperties)

export class SheetError extends Error {
  constructor(message, status = 0) { super(message); this.name = 'SheetError'; this.status = status; }
}

/** Клієнт API з токеном. fetchFn підміняється в тестах. */
export function sheetsApi(token, fetchFn = fetch) {
  async function call(url, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetchFn(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new SheetError('Немає зв’язку з Google');
    }
    if (res.status === 401) throw new SheetError('Потрібно увійти в Google', 401);
    if (res.status === 404) throw new SheetError('Таблицю «Комора» не знайдено в Google Drive', 404);
    if (res.status === 403) throw new SheetError('Немає доступу до таблиці', 403);
    if (!res.ok) throw new SheetError(`Google відповів помилкою ${res.status}`, res.status);
    return res.status === 204 ? null : res.json();
  }

  return {
    /** Наша таблиця в Drive (найстаріша, якщо їх кілька) або null. */
    async find() {
      const q = `appProperties has { key='${MARK.key}' and value='${MARK.value}' } and trashed=false`;
      const r = await call(`${DRIVE}?${new URLSearchParams({ q, fields: 'files(id,name)', orderBy: 'createdTime', spaces: 'drive' })}`);
      return r.files?.[0]?.id ?? null;
    },

    /** Створити таблицю з аркушами products і events. Повертає id. */
    async create(title = 'Комора') {
      const sheet = (name, cols) => ({
        properties: { title: name, gridProperties: { frozenRowCount: 1, columnCount: cols.length } },
        data: [{ startRow: 0, startColumn: 0, rowData: [{ values: cols.map((c) => ({ userEnteredValue: { stringValue: c }, userEnteredFormat: { textFormat: { bold: true } } })) }] }],
      });
      const r = await call(SHEETS, {
        method: 'POST',
        body: { properties: { title, locale: 'uk_UA' }, sheets: [sheet('products', PRODUCT_COLS), sheet('events', EVENT_COLS)] },
      });
      await call(`${DRIVE}/${r.spreadsheetId}?fields=id`, { method: 'PATCH', body: { appProperties: { [MARK.key]: MARK.value } } });
      return r.spreadsheetId;
    },

    /** Усі товари (з номерами рядків) і події, починаючи з eventsFrom. */
    async read(id, eventsFrom = 0) {
      const ranges = [`products!A2:${P_END}`, `events!A${eventsFrom + 2}:${E_END}`];
      const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
      const r = await call(`${SHEETS}/${id}/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`);
      const [p, e] = r.valueRanges;
      const toObj = (cols) => (row) => Object.fromEntries(cols.map((c, i) => [c, row[i] ?? '']));
      const products = (p.values || []).map((row, i) => ({ ...toObj(PRODUCT_COLS)(row), _row: i + 2 }));
      const events = (e.values || []).map(toObj(EVENT_COLS));
      return { products, events };
    },

    /** Дописати події в кінець аркуша events. */
    async appendEvents(id, events) {
      if (!events.length) return;
      await call(`${SHEETS}/${id}/values/${encodeURIComponent(`events!A1:${E_END}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
        method: 'POST', body: { values: events.map((e) => EVENT_COLS.map((c) => cell(e[c]))) },
      });
    },

    /** Перевірити, що це таблиця Комори (є аркуші products і events з потрібними заголовками). */
    async checkKomora(id) {
      let r;
      try {
        r = await call(`${SHEETS}/${id}/values:batchGet?ranges=${encodeURIComponent('products!A1:B1')}&ranges=${encodeURIComponent('events!A1:B1')}`);
      } catch (err) {
        if (err.status === 400) throw new SheetError('Це не таблиця Комори', 400);
        throw err;
      }
      const [p, e] = r.valueRanges;
      if (p.values?.[0]?.[0] !== 'id' || e.values?.[0]?.[0] !== 'id') throw new SheetError('Це не таблиця Комори');
    },

    /** Учасники: [{ id, email, name, role }] (role: owner | writer | …). */
    async members(id) {
      const r = await call(`${DRIVE}/${id}/permissions?${new URLSearchParams({ fields: 'permissions(id,emailAddress,displayName,role,type)' })}`);
      return (r.permissions || []).filter((x) => x.type === 'user').map((x) => ({ id: x.id, email: x.emailAddress || '', name: x.displayName || '', role: x.role }));
    },

    /** Запросити людину: доступ на редагування і лист від Google. */
    async invite(id, email) {
      const qs = new URLSearchParams({
        sendNotificationEmail: 'true',
        emailMessage: 'Запрошую до спільної Комори. 1) Відкрийте таблицю за кнопкою в цьому листі (достатньо один раз, щоб Google її показав). 2) Відкрийте https://sdhnik.github.io/komora_v2/ , увійдіть через Google і виберіть «Мене запросили до спільної комори».',
      });
      try {
        await call(`${DRIVE}/${id}/permissions?${qs}`, { method: 'POST', body: { type: 'user', role: 'writer', emailAddress: email } });
      } catch (err) {
        if (err.status === 400) throw new SheetError('Google не прийняв цю адресу. Перевірте пошту', 400);
        throw err;
      }
    },

    /** Забрати доступ (власник — у будь-кого, учасник — у себе). */
    async removeMember(id, permissionId) {
      await call(`${DRIVE}/${id}/permissions/${permissionId}`, { method: 'DELETE' });
    },

    /** Оновити товари: update — [{ row, product }], add — [product]. */
    async writeProducts(id, { update = [], add = [] }) {
      if (update.length) {
        await call(`${SHEETS}/${id}/values:batchUpdate`, {
          method: 'POST',
          body: { valueInputOption: 'RAW', data: update.map(({ row, product }) => ({ range: `products!A${row}:${P_END}${row}`, values: [PRODUCT_COLS.map((c) => cell(product[c]))] })) },
        });
      }
      if (add.length) {
        await call(`${SHEETS}/${id}/values/${encodeURIComponent(`products!A1:${P_END}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
          method: 'POST', body: { values: add.map((p) => PRODUCT_COLS.map((c) => cell(p[c]))) },
        });
      }
    },
  };
}

const cell = (v) => (v === null || v === undefined ? '' : typeof v === 'boolean' || typeof v === 'number' ? v : String(v));
