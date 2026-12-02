import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { setMeta, setAuthor, loadAll, addEvent, undoEvent, saveProduct, deleteProduct, pendingCount, importBackup, exportBackup, saveSettings, enqueueAll, getMeta } from '../db.js';
import { syncNow, resetSyncState } from '../sync.js';
import { AuthNeeded, getToken, dropToken, restoreToken, loadGis, signOut, fetchProfile } from '../google/auth.js';
import { sheetsApi } from '../google/sheets.js';
import { pickSharedSheet } from '../google/picker.js';
import { buildWeek, replay, forecast, boughtValue } from '../core/model.js';
import { todayISO, addDays } from '../core/dates.js';
import { TabBar, Toast } from './components.jsx';
import { ListScreen } from './ListScreen.jsx';
import { CheckScreen } from './CheckScreen.jsx';
import { StockScreen } from './StockScreen.jsx';
import { ProductScreen } from './ProductScreen.jsx';
import { SettingsScreen } from './SettingsScreen.jsx';
import { AddScreen } from './AddScreen.jsx';
import { EditScreen } from './EditScreen.jsx';
import { Onboarding } from './Onboarding.jsx';

// Маршрут: вкладка (list | stock) + необов'язковий екран поверх неї.
// Екрани поверх кладуться в history, тож системна кнопка «назад» на Android працює.
const initialRoute = () => history.state?.route ?? { tab: 'list' };

export function App() {
  const [data, setData] = useState(null);
  const [pending, setPending] = useState(0);
  const [route, setRoute] = useState(initialRoute);
  const [toast, setToast] = useState(null);
  const [today, setToday] = useState(todayISO());
  const timer = useRef(null);
  const [members, setMembers] = useState([]);
  const [sync, setSync] = useState({ status: 'idle', error: null, lastSync: null, eventsTotal: null });
  const syncing = useRef(false);
  const settingsRef = useRef(null);
  settingsRef.current = data?.settings ?? null;

  const reload = async () => {
    const [d, n] = await Promise.all([loadAll(), pendingCount()]);
    setAuthor(d.settings.google?.email);
    setData(d);
    setPending(n);
    setToday(todayISO());
  };

  // Синхронізація: тиха у фоні; при ручному запуску — з повідомленням.
  const runSync = async (manual = false) => {
    // Без await до getToken: вікно Google можна відкрити лише одразу після дотику.
    const g = settingsRef.current?.google;
    if (!g?.sheetId || syncing.current) return;
    syncing.current = true;
    setSync((x) => ({ ...x, status: 'syncing' }));
    try {
      const token = await getToken({ interactive: manual, hint: g.email });
      const r = await syncNow(g, token);
      const meta = await getMeta('syncState');
      setSync({ status: 'ok', error: null, lastSync: meta?.lastSync ?? null, eventsTotal: r?.eventsTotal ?? null });
      if (r && (r.pulledEvents || r.pulledProducts )) await reload();
      else setPending(await pendingCount());
      if (manual) showToast('Синхронізовано');
    } catch (err) {
      if (err instanceof AuthNeeded || err.status === 401) {
        if (err.status === 401) await dropToken();
        setSync((x) => ({ ...x, status: 'auth', error: 'Натисніть, щоб увійти в Google' }));
        if (manual && err.status === 401) showToast('Сесія Google закінчилась. Натисніть ще раз');
      } else {
        setSync((x) => ({ ...x, status: 'error', error: err.message }));
        if (manual) showToast(err.message);
      }
    } finally {
      syncing.current = false;
    }
  };

  useEffect(() => {
    loadGis().catch(() => {});
    restoreToken()
      .catch(() => {}).then(() => reload()).then(() => runSync());
    getMeta('members').then((m) => m && setMembers(m));
    getMeta('syncState').then((m) => m?.lastSync && setSync((x) => ({ ...x, lastSync: m.lastSync, eventsTotal: m.eventsCount })));
    const onPop = (e) => setRoute(e.state?.route ?? { tab: 'list' });
    const onVisible = () => document.visibilityState === 'visible' && reload().then(() => runSync());
    const onOnline = () => runSync();
    window.addEventListener('popstate', onPop);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Є нові зміни — відправляємо за кілька секунд (кілька дотиків поспіль підуть разом).
  useEffect(() => {
    if (!pending || !data?.settings.google?.sheetId) return;
    const t = setTimeout(() => runSync(), 2500);
    return () => clearTimeout(t);
  }, [pending, data?.settings.google?.sheetId]);

  // Список відкрито (наприклад, у магазині вдвох) — забираємо зміни інших кожні 20 секунд.
  useEffect(() => {
    if (route.screen || route.tab !== 'list' || !data?.settings.google?.sheetId) return;
    const t = setInterval(() => document.visibilityState === 'visible' && runSync(), 20000);
    return () => clearInterval(t);
  }, [route.screen, route.tab, data?.settings.google?.sheetId]);

  const week = useMemo(() => data && buildWeek(data.products, data.events, data.settings, today), [data, today]);

  // Що куплено в цей похід: з суботи перед днем покупок, а посеред тижня — за сьогодні.
  const session = useMemo(() => {
    if (!week) return [];
    const eve = addDays(week.trip, -1);
    const start = today < eve ? today : eve;
    const out = [];
    for (const x of week.items) {
      const buys = x.state.history.filter((e) => e.type === 'bought' && e.date >= start);
      if (buys.length) out.push({ ...x, event: buys[buys.length - 1] });
    }
    return out;
  }, [week, today]);

  // Налаштування завжди беремо з бази, а не з поточного рендера: дія могла початися
  // до того, як інша дія (наприклад, вхід у Google) їх змінила.
  const patchSettings = async (patch) => saveSettings({ ...(await loadAll()).settings, ...patch });

  const navigate = (next) => {
    history.pushState({ route: next }, '');
    setRoute(next);
    window.scrollTo(0, 0);
  };
  const open = (screen, extra = {}) => navigate({ tab: route.tab, screen, ...extra });
  const back = () => (history.state?.route?.screen ? history.back() : setRoute({ tab: route.tab }));
  const setTab = (tab) => {
    history.replaceState({ route: { tab } }, '');
    setRoute({ tab });
    window.scrollTo(0, 0);
  };

  const showToast = (text, undo) => {
    clearTimeout(timer.current);
    setToast({ text, undo });
    timer.current = setTimeout(() => setToast(null), 6000);
  };
  const withUndo = (text, ev) =>
    showToast(text, async () => {
      clearTimeout(timer.current);
      setToast(null);
      await undoEvent(ev);
      reload();
    });

  const act = {
    buy: async (p, packs, size) => {
      const ev = await addEvent(p.id, 'bought', boughtValue(packs, size, p));
      await reload();
      withUndo(`Куплено: ${p.name}`, ev);
    },
    undo: async (ev) => { await undoEvent(ev); reload(); },
    answer: async (p, value) => { await addEvent(p.id, 'checked', value); await reload(); },
    ranOut: async (p) => {
      const ev = await addEvent(p.id, 'ranOut');
      await reload();
      withUndo(`${p.name}: додано в список`, ev);
    },
    refine: async (p, value) => {
      const ev = await addEvent(p.id, 'checked', value);
      await reload();
      withUndo('Залишок уточнено', ev);
    },
    archive: async (p, archived) => {
      await saveProduct({ ...p, archived });
      if (!archived) await addEvent(p.id, 'added'); // повернений товар вчиться заново
      await reload();
      showToast(archived ? `${p.name}: в архіві` : `${p.name}: повернуто`);
    },
    remove: async (p) => {
      await deleteProduct(p.id);
      back();
      await reload();
      showToast(`${p.name}: видалено`);
    },
    later: (what) => showToast(what),
    syncNow: () => runSync(true),
    // Вхід через Google: знайти свою таблицю «Комора» в Drive або створити нову.
    // getToken — першим, без await перед ним (вікно Google відкривається лише після дотику).
    connectGoogle: async ({ restore = false } = {}) => {
      const token = await getToken({ interactive: true });
      const profile = await fetchProfile(token);
      const api = sheetsApi(token);
      let sheetId = await api.find();
      const found = Boolean(sheetId);
      if (!sheetId) sheetId = await api.create();
      const current = (await loadAll()).settings;
      const google = { ...profile, sheetId };
      await saveSettings({ ...current, google, ...(restore ? { welcomed: true } : {}) });
      setAuthor(profile.email);
      await resetSyncState();
      await enqueueAll(); // своє локальне — в таблицю (події, що вже там є, не продублюються)
      settingsRef.current = { ...current, google };
      await reload();
      await runSync();
      const products = (await loadAll()).products.length;
      showToast(found ? 'Знайдено вашу таблицю «Комора»' : 'Таблицю «Комора» створено у вашому Google Drive');
      return { found, products };
    },
    // Кінець першого запуску: додати вибрані товари і одразу спитати, скільки їх удома.
    finishOnboarding: async (list) => {
      for (const fields of list) await saveProduct(fields);
      await saveSettings({ ...(await loadAll()).settings, welcomed: true });
      await reload();
      navigate(list.length ? { tab: 'list', screen: 'check' } : { tab: 'list' });
    },
    // Спільна комора.
    loadMembers: async () => {
      const g = settingsRef.current?.google;
      if (!g?.sheetId) return [];
      const list = await sheetsApi(await getToken({ hint: g.email })).members(g.sheetId);
      setMembers(list);
      await setMeta('members', list);
      return list;
    },
    invite: async (email) => {
      const g = settingsRef.current?.google;
      const token = await getToken({ interactive: true, hint: g.email });
      await sheetsApi(token).invite(g.sheetId, email.trim());
      await act.loadMembers();
      showToast(`Запрошення надіслано: ${email.trim()}`);
    },
    removeMember: async (m) => {
      const g = settingsRef.current?.google;
      const token = await getToken({ interactive: true, hint: g.email });
      await sheetsApi(token).removeMember(g.sheetId, m.id);
      await act.loadMembers();
      showToast(`${m.name || m.email}: доступ забрано`);
    },
    // Приєднатися до таблиці, якою поділились: дані на цьому телефоні замінюються спільними.
    joinShared: async () => {
      const hint = settingsRef.current?.google?.email;
      const token = await getToken({ interactive: true, hint });
      const profile = await fetchProfile(token);
      const picked = await pickSharedSheet(token);
      if (!picked) return false;
      await sheetsApi(token).checkKomora(picked.id);
      const current = (await loadAll()).settings;
      const google = { ...profile, sheetId: picked.id };
      await importBackup({ app: 'komora', products: [], events: [], settings: current }); // очистити телефон і чергу
      await saveSettings({ ...current, google, welcomed: true });
      setAuthor(profile.email);
      await resetSyncState();
      settingsRef.current = { ...current, google };
      history.replaceState({ route: { tab: 'list' } }, '');
      setRoute({ tab: 'list' });
      await reload();
      await runSync();
      act.loadMembers().catch(() => {});
      showToast('Ви приєдналися до спільної комори');
      return true;
    },
    // Вийти зі спільної: забрати свій доступ. Дані на телефоні лишаються, таблицю можна створити свою.
    leaveShared: async () => {
      const g = settingsRef.current?.google;
      const token = await getToken({ interactive: true, hint: g.email });
      const api = sheetsApi(token);
      const me = (await api.members(g.sheetId)).find((m) => m.email.toLowerCase() === g.email.toLowerCase());
      if (me && me.role !== 'owner') await api.removeMember(g.sheetId, me.id);
      await patchSettings({ google: null });
      setMembers([]);
      await setMeta('members', []);
      setSync({ status: 'idle', error: null, lastSync: null, eventsTotal: null });
      await reload();
      showToast('Ви вийшли зі спільної комори. Увійдіть знову, щоб вести свою');
    },
    disconnect: async () => {
      await signOut();
      await patchSettings({ google: null });
      setMembers([]);
      await setMeta('members', []);
      setAuthor('');
      setSync({ status: 'idle', error: null, lastSync: null, eventsTotal: null });
      await reload();
      showToast('Ви вийшли. Дані на телефоні залишились');
    },
    saveSettings: async (patch) => {
      await patchSettings(patch);
      await reload();
    },
    backup: async () => {
      const copy = await exportBackup();
      const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `komora-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      await patchSettings({ lastBackupAt: new Date().toISOString() });
      await reload();
      showToast('Копію збережено');
    },
    addProducts: async (list) => {
      for (const fields of list) await saveProduct(fields);
      await reload();
    },
    saveEdit: async (p, fields) => {
      await saveProduct({ ...p, ...fields });
      await reload();
      showToast('Збережено');
    },
    startFresh: async () => {
      await patchSettings({ welcomed: true });
      await reload();
      navigate({ tab: 'list', screen: 'add' });
    },
    restoreFile: async (backup) => {
      await importBackup(backup);
      const restored = (await loadAll()).settings;
      await saveSettings({ ...restored, welcomed: true });
      if (restored.google) await enqueueAll(); // відновлене має дійти й до таблиці
      await reload();
      showToast('Дані відновлено');
      runSync();
    },
    wipe: async () => {
      await importBackup({ app: 'komora', products: [], events: [], settings: { ...(await loadAll()).settings, welcomed: false } });
      history.replaceState({ route: { tab: 'list' } }, '');
      setRoute({ tab: 'list' });
      await reload();
    },
  };

  if (!data || !week) return null;

  const itemFor = (id) => {
    const found = week.items.find((x) => x.product.id === id);
    if (found) return found;
    const p = data.products.find((x) => x.id === id);
    if (!p) return null;
    const state = replay(p, data.events, today);
    return { product: p, state, ...forecast(p, state, data.settings, today) };
  };

  const common = { week, data, today, pending, sync, members, act, open, back };
  let screen;
  if (!data.settings.welcomed) {
    return (
      <>
        <Onboarding data={data} act={act} />
        <Toast toast={toast} low />
      </>
    );
  }
  if (route.screen === 'add') screen = <AddScreen {...common} />;
  else if (route.screen === 'edit') screen = <EditScreen {...common} key={route.id} item={itemFor(route.id)} />;
  else if (route.screen === 'check') screen = <CheckScreen {...common} />;
  else if (route.screen === 'product') screen = <ProductScreen {...common} item={itemFor(route.id)} />;
  else if (route.screen === 'settings') screen = <SettingsScreen {...common} />;
  else if (route.tab === 'stock') screen = <StockScreen {...common} />;
  else screen = <ListScreen {...common} session={session} />;

  const tabs = !route.screen;
  return (
    <>
      {screen}
      {tabs && <TabBar tab={route.tab} onTab={setTab} />}
      <Toast toast={toast} low={!tabs} />
    </>
  );
}
