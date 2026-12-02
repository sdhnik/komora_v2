import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAll, saveProduct, addEvent, pendingCount, _reset, deleteProduct, enqueueAll, setAuthor } from '../src/db.js';
import { syncNow, resetSyncState } from '../src/sync.js';
import { sheetsApi, PRODUCT_COLS, EVENT_COLS } from '../src/google/sheets.js';

// Імітація Google Sheets + Drive API: аркуші products і events як масиви рядків (перший — заголовки).
function fakeGoogle({ token = 't1' } = {}) {
  const g = { files: [], sheets: {} };
  const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
  const rangeRows = (range) => {
    const [name, cells] = decodeURIComponent(range).split('!');
    const start = Number((cells.split(':')[0].match(/\d+/) || [1])[0]);
    return { name, start };
  };
  g.fetch = vi.fn(async (url, opts = {}) => {
    if (opts.headers?.Authorization !== `Bearer ${token}`) return json({}, 401);
    const u = new URL(url);
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/drive/v3/files') {
      return json({ files: g.files.filter((f) => f.appProperties?.komora === 'v2').map(({ id }) => ({ id, name: 'Комора' })) });
    }
    const perm = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/permissions(?:\/([^/]+))?$/);
    if (perm) {
      const f = g.files.find((x) => x.id === perm[1]);
      if (!f) return json({}, 404);
      f.perms ??= [{ id: 'p0', type: 'user', role: 'owner', emailAddress: 'me@gmail.com', displayName: 'Я' }];
      if (opts.method === 'POST') { f.perms.push({ id: `p${f.perms.length}`, type: 'user', role: body.role, emailAddress: body.emailAddress }); g.mail = u.searchParams.get('sendNotificationEmail'); return json({}); }
      if (opts.method === 'DELETE') { f.perms = f.perms.filter((x) => x.id !== perm[2]); return { ok: true, status: 204 }; }
      return json({ permissions: f.perms });
    }
    if (u.pathname.startsWith('/drive/v3/files/')) {
      const f = g.files.find((x) => x.id === u.pathname.split('/').pop());
      if (!f) return json({}, 404);
      Object.assign(f, body);
      return json({ id: f.id });
    }
    if (u.pathname === '/v4/spreadsheets' && opts.method === 'POST') {
      const id = `s${g.files.length + 1}`;
      g.files.push({ id });
      g.sheets[id] = { products: [PRODUCT_COLS], events: [EVENT_COLS] };
      return json({ spreadsheetId: id });
    }
    const m = u.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values(.*)$/);
    const book = m && g.sheets[m[1]];
    if (!book) return json({}, 404);
    const rest = decodeURIComponent(m[2]);
    if (rest === ':batchGet') {
      const valueRanges = u.searchParams.getAll('ranges').map((r) => {
        const { name, start } = rangeRows(r);
        return { range: r, values: book[name].slice(start - 1).map((row) => [...row]) };
      });
      return json({ valueRanges });
    }
    if (rest === ':batchUpdate') {
      for (const d of body.data) { const { name, start } = rangeRows(d.range); book[name][start - 1] = d.values[0]; }
      return json({});
    }
    if (rest.endsWith(':append')) {
      const { name } = rangeRows(rest.slice(1, -':append'.length));
      book[name].push(...body.values);
      return json({});
    }
    return json({}, 400);
  });
  g.rows = (id, name) => g.sheets[id][name].slice(1).map((r) => Object.fromEntries(g.sheets[id][name][0].map((c, i) => [c, r[i]])));
  return g;
}

const base = { icon: 'rice', packType: 'pack', packSize: 1, unit: 'kg', daysPerPack: 14, storage: 'cupboard', shelfLifeDays: null };

beforeEach(async () => {
  await _reset();
  indexedDB.deleteDatabase('komora-v2');
  setAuthor('');
});

async function newSheet(g) {
  const api = sheetsApi('t1', g.fetch);
  return api.create();
}

describe('таблиця в Google Drive', () => {
  it('створює позначену таблицю й знаходить її знову', async () => {
    const g = fakeGoogle();
    const api = sheetsApi('t1', g.fetch);
    expect(await api.find()).toBeNull();
    const id = await api.create();
    expect(await api.find()).toBe(id);
    expect(g.sheets[id].events[0]).toEqual(EVENT_COLS);
  });

  it('прострочений токен — помилка 401', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    await expect(syncNow({ sheetId: id }, 'old', g.fetch)).rejects.toMatchObject({ status: 401 });
  });
});

describe('синхронізація', () => {
  it('відправляє чергу з автором і очищає її', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    setAuthor('me@gmail.com');
    const p = await saveProduct({ name: 'Гречка', ...base });
    await addEvent(p.id, 'bought', 2, '2026-11-29');
    expect(await pendingCount()).toBe(3);

    const r = await syncNow({ sheetId: id }, 't1', g.fetch);
    expect(r.pushed).toBe(3);
    expect(await pendingCount()).toBe(0);
    expect(g.rows(id, 'products')).toHaveLength(1);
    const ev = g.rows(id, 'events');
    expect(ev.map((e) => e.type)).toEqual(['added', 'bought']);
    expect(ev[1]).toMatchObject({ value: 2, by: 'me@gmail.com' });
  });

  it('новий телефон: забирає все, а своє не дублює', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    const p = await saveProduct({ name: 'Гречка', ...base });
    await addEvent(p.id, 'bought', 1, '2026-11-29');
    await syncNow({ sheetId: id }, 't1', g.fetch);
    const before = g.rows(id, 'events').length;

    // той самий телефон «підключається знову»: черга з усього локального
    await resetSyncState();
    await enqueueAll();
    await syncNow({ sheetId: id }, 't1', g.fetch);
    expect(g.rows(id, 'events')).toHaveLength(before);
    expect(g.rows(id, 'products')).toHaveLength(1);

    // зовсім новий телефон
    await _reset();
    indexedDB.deleteDatabase('komora-v2');
    await resetSyncState();
    await syncNow({ sheetId: id }, 't1', g.fetch);
    const { products, events } = await loadAll();
    expect(products.map((x) => x.name)).toEqual(['Гречка']);
    expect(events).toHaveLength(before);
  });

  it('правки в таблиці доходять, а новіші товари в таблиці не перезаписуються', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    const p = await saveProduct({ name: 'Гречка', ...base });
    await syncNow({ sheetId: id }, 't1', g.fetch);
    const row = g.sheets[id].products[1];
    row[PRODUCT_COLS.indexOf('name')] = 'Гречка ядриця';
    row[PRODUCT_COLS.indexOf('updatedAt')] = '2999-01-01T00:00:00.000Z';
    await syncNow({ sheetId: id }, 't1', g.fetch);
    expect((await loadAll()).products[0].name).toBe('Гречка ядриця');

    // стара локальна правка не перетирає новішу з таблиці
    await enqueueAll();
    await syncNow({ sheetId: id }, 't1', g.fetch);
    expect(g.rows(id, 'products')[0].name).toBe('Гречка ядриця');
    expect(p.id).toBeTruthy();
  });

  it('події з іншого телефону не губляться', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    const p = await saveProduct({ name: 'Молоко', ...base });
    await syncNow({ sheetId: id }, 't1', g.fetch);
    // інша людина дописала подію
    g.sheets[id].events.push(['x1', '2026-12-01', p.id, 'bought', 2, '2026-12-01T10:00:00.000Z', 1, 'wife@gmail.com']);
    await addEvent(p.id, 'checked', 'week', '2026-12-01');
    await syncNow({ sheetId: id }, 't1', g.fetch);
    await syncNow({ sheetId: id }, 't1', g.fetch);
    const { events } = await loadAll();
    expect(events.find((e) => e.id === 'x1')).toMatchObject({ by: 'wife@gmail.com', value: '2' });
    expect(g.rows(id, 'events').filter((e) => e.type === 'checked')).toHaveLength(1);
  });

  it('видалення доходить до таблиці', async () => {
    const g = fakeGoogle();
    const id = await newSheet(g);
    const p = await saveProduct({ name: 'Гречка', ...base });
    await syncNow({ sheetId: id }, 't1', g.fetch);
    await deleteProduct(p.id);
    await syncNow({ sheetId: id }, 't1', g.fetch);
    expect(g.rows(id, 'products')[0].deleted).toBe(true);
  });

  it('таблицю видалили — зрозуміла помилка, черга не зникає', async () => {
    const g = fakeGoogle();
    await saveProduct({ name: 'Гречка', ...base });
    await expect(syncNow({ sheetId: 'gone' }, 't1', g.fetch)).rejects.toMatchObject({ status: 404 });
    expect(await pendingCount()).toBe(2);
  });
});

describe('спільна комора', () => {
  it('запрошення, список учасників, забрати доступ; перевірка, що таблиця — Комори', async () => {
    const g = fakeGoogle();
    const api = sheetsApi('t1', g.fetch);
    const id = await api.create();
    await api.checkKomora(id);
    await api.invite(id, 'wife@gmail.com');
    expect(g.mail).toBe('true');
    const list = await api.members(id);
    expect(list.map((m) => [m.email, m.role])).toEqual([['me@gmail.com', 'owner'], ['wife@gmail.com', 'writer']]);
    await api.removeMember(id, list[1].id);
    expect(await api.members(id)).toHaveLength(1);

    g.sheets.other = { products: [['a', 'b']], events: [['x']] };
    await expect(api.checkKomora('other')).rejects.toThrow('не таблиця Комори');
  });
});
