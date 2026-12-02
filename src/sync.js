// Синхронізація з таблицею «Комора» в Google Drive користувача.
// Телефон — робоча копія. Спершу забираємо нове з таблиці, потім відправляємо чергу:
// так події, які вже є в таблиці (відновлення на новому телефоні), не продублюються.

import { readOutbox, clearOutbox, mergeRemote, getMeta, setMeta } from './db.js';
import { sheetsApi } from './google/sheets.js';

const NUM = (v) => (v === '' || v === null || v === undefined ? undefined : Number(String(v).replace(',', '.')));
const BOOL = (v) => v === true || String(v).toLowerCase() === 'true';

/** Рядок таблиці → товар. */
export function parseProduct(r) {
  return {
    id: String(r.id),
    name: String(r.name ?? ''),
    icon: r.icon || 'cart',
    packType: r.packType || 'package',
    packSize: NUM(r.packSize) ?? 1,
    unit: r.unit || 'pcs',
    daysPerPack: NUM(r.daysPerPack),
    perWeek: NUM(r.perWeek),
    storage: r.storage || 'cupboard',
    shelfLifeDays: NUM(r.shelfLifeDays) ?? null,
    archived: BOOL(r.archived),
    deleted: BOOL(r.deleted),
    updatedAt: String(r.updatedAt || ''),
  };
}

/** Рядок таблиці → подія. */
export function parseEvent(r) {
  return {
    id: String(r.id),
    date: String(r.date),
    productId: String(r.productId),
    type: String(r.type),
    value: r.value === '' || r.value === undefined || r.value === null ? null : String(r.value),
    createdAt: String(r.createdAt || ''),
    seq: NUM(r.seq) ?? 0,
    by: String(r.by || ''),
  };
}

/**
 * Один цикл синхронізації. Повертає { pushed, pulledEvents, pulledProducts, eventsTotal }.
 * Кидає SheetError (status 401 — треба увійти знову, 404 — таблицю видалено).
 */
export async function syncNow({ sheetId }, token, fetchFn) {
  if (!sheetId) return null;
  const api = sheetsApi(token, fetchFn);
  const state = (await getMeta('syncState')) || { eventsCount: 0 };

  // 1. Забрати нове: усі товари (їх небагато) і події після вже прочитаних.
  const remote = await api.read(sheetId, state.eventsCount);
  const events = remote.events.filter((r) => r.id).map(parseEvent);
  const products = remote.products.filter((r) => r.id).map(parseProduct);
  const merged = await mergeRemote(events, products);
  const eventsCount = state.eventsCount + remote.events.length;

  // 2. Відправити чергу.
  const outbox = await readOutbox();
  if (outbox.length) {
    const known = new Set(events.map((e) => e.id));
    const fresh = outbox.filter((o) => o.kind === 'event' && !known.has(o.data.id)).map((o) => o.data);
    const latest = new Map();
    for (const o of outbox) if (o.kind === 'product') latest.set(o.data.id, o.data);
    const rows = new Map(remote.products.filter((r) => r.id).map((r) => [String(r.id), r]));
    const update = [];
    const add = [];
    for (const p of latest.values()) {
      const r = rows.get(p.id);
      if (!r) add.push(p);
      else if (!(String(r.updatedAt) > String(p.updatedAt ?? ''))) update.push({ row: r._row, product: p });
    }
    await api.writeProducts(sheetId, { update, add });
    await api.appendEvents(sheetId, fresh);
    await clearOutbox(outbox.map((o) => o.seq));
  }

  // Свої щойно відправлені події прочитаємо наступного разу (дублікати відсіються за id):
  // так не пропустимо події інших людей, дописані в той самий момент.
  await setMeta('syncState', { eventsCount, lastSync: new Date().toISOString() });
  return { pushed: outbox.length, pulledEvents: merged.addedEvents, pulledProducts: merged.changedProducts, eventsTotal: eventsCount };
}

/** Після підключення таблиці: забрати все з початку. */
export async function resetSyncState() {
  await setMeta('syncState', { eventsCount: 0, lastSync: null });
}
