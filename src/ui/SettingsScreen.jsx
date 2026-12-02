import { useRef, useState } from 'preact/hooks';
import { Head, Ico, Stepper, GoogleButton } from './components.jsx';
import { dayMonth, plural } from './format.js';
import { todayISO } from '../core/dates.js';
import { SharedCard } from './SharedCard.jsx';

const when = (iso) => {
  if (!iso) return 'ще не було';
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  const day = todayISO(d);
  return day === todayISO() ? `сьогодні о ${hm}` : `${dayMonth(day)} о ${hm}`;
};

const DAYS = [[1, 'Пн', 'Понеділок'], [2, 'Вт', 'Вівторок'], [3, 'Ср', 'Середа'], [4, 'Чт', 'Четвер'], [5, 'Пт', 'Пʼятниця'], [6, 'Сб', 'Субота'], [7, 'Нд', 'Неділя']];

export function SettingsScreen({ data, pending, sync, members, act, back }) {
  const s = data.settings;
  const [sureRestore, setSureRestore] = useState(null);
  const [sureWipe, setSureWipe] = useState(false);
  const [error, setError] = useState('');
  const [gError, setGError] = useState('');
  const [gBusy, setGBusy] = useState(false);
  const file = useRef(null);
  const g = s.google;

  const signIn = () => {
    setGError('');
    setGBusy(true);
    act.connectGoogle().catch((err) => setGError(err.message)).finally(() => setGBusy(false));
  };

  const onFile = async (e) => {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!f) return;
    try {
      setError('');
      setSureRestore(JSON.parse(await f.text()));
    } catch {
      setError('Не вдалося прочитати файл');
    }
  };
  const restore = async () => {
    try {
      await act.restoreFile(sureRestore);
      setSureRestore(null);
    } catch (err) {
      setError(err.message);
      setSureRestore(null);
    }
  };

  return (
    <main class="screen no-tabs">
      <Head left={<button class="round" aria-label="Назад" onClick={back}><Ico name="back" size={20} width={2} /></button>} title="Налаштування" />

      <h2 class="set-title">Покупки</h2>
      <div class="card set-card">
        <div>
          <b>День покупок</b>
          <small>Якщо магазин зачинено, ідіть напередодні: список той самий</small>
        </div>
        <div class="days7">
          {DAYS.map(([n, short, full]) => (
            <button key={n} class={s.shoppingDay === n ? 'on' : ''} aria-pressed={s.shoppingDay === n} aria-label={full} onClick={() => act.saveSettings({ shoppingDay: n })}>{short}</button>
          ))}
        </div>
        <div class="set-row">
          <div><b>Запас днів</b><small>Брати понад тиждень, на випадок затримки</small></div>
          <Stepper value={s.bufferDays} onDec={() => act.saveSettings({ bufferDays: Math.max(0, s.bufferDays - 1) })} onInc={() => act.saveSettings({ bufferDays: Math.min(3, s.bufferDays + 1) })} />
        </div>
      </div>

      <h2 class="set-title">Google Drive</h2>
      {!g ? (
        <div class="card set-card">
          <div class="set-row" style={{ border: 0, paddingTop: 0 }}>
            <div class="set-ico" style={{ background: '#EEF0EC' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#A4A9A5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5H7z" /></svg>
            </div>
            <div style={{ flex: 1 }}><b>Не підключено</b><small>{pending} {plural(pending, ['зміна чекає', 'зміни чекають', 'змін чекають'])} на відправку</small></div>
          </div>
          <p class="g-note">Увійдіть через Google: Комора створить у вашому Google Drive таблицю «Комора» і зберігатиме там копію даних. Інших ваших файлів вона не бачить.</p>
          <GoogleButton busy={gBusy} onClick={signIn} />
          {gError && <p class="note" style={{ color: '#D2401F', padding: 0 }}>{gError}</p>}
        </div>
      ) : (
        <div class="card set-card">
          <div class="set-row" style={{ border: 0, paddingTop: 0 }}>
            <div class="set-ico" style={{ background: sync.status === 'error' ? '#FFEDE5' : sync.status === 'auth' ? '#FFF1E8' : '#E3F2E8' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={sync.status === 'error' ? '#D2401F' : sync.status === 'auth' ? '#E0532A' : '#2E7D57'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5H7z" />
                {sync.status === 'error' || sync.status === 'auth' ? <path d="M12 10.5v3M12 15.8v.01" stroke-width="2" /> : <path d="M9.5 13.5l2 2 3.5-3.5" />}
              </svg>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{sync.status === 'syncing' ? 'Синхронізую…' : sync.status === 'auth' ? 'Потрібно увійти знову' : sync.status === 'error' ? 'Помилка синхронізації' : 'Синхронізовано'}</b>
              <small>{sync.status === 'error' || sync.status === 'auth' ? sync.error : `Останній раз ${when(sync.lastSync)}${pending ? ` · ${pending} ${plural(pending, ['зміна чекає', 'зміни чекають', 'змін чекають'])}` : ' · нічого не чекає'}`}</small>
            </div>
          </div>
          <div class="kv">
            <div><span>Акаунт</span><b>{g.email}</b></div>
            <div><span>Таблиця</span><a href={`https://docs.google.com/spreadsheets/d/${g.sheetId}`} target="_blank" rel="noopener">Відкрити «Комора»</a></div>
            {sync.eventsTotal !== null && <div><span>Подій у таблиці</span><b>{sync.eventsTotal}</b></div>}
          </div>
          <div class="two">
            <button class="btn-dark" disabled={sync.status === 'syncing'} onClick={act.syncNow}>{sync.status === 'syncing' ? 'Зачекайте…' : sync.status === 'auth' ? 'Увійти' : 'Синхронізувати'}</button>
            <button class="btn-soft" style={{ height: '48px', borderRadius: '14px', boxShadow: 'none', background: '#F3F4F1' }} onClick={act.disconnect}>Вийти</button>
          </div>
        </div>
      )}

      {g && (
        <>
          <h2 class="set-title">Спільна комора</h2>
          <SharedCard data={data} members={members} act={act} />
        </>
      )}

      <h2 class="set-title">Резервна копія</h2>
      <div class="card set-list">
        <button onClick={act.backup}>
          <Ico name="download" size={22} width={1.8} />
          <span><b>Зберегти копію у файл</b><small>{s.lastBackupAt ? `Остання: ${dayMonth(s.lastBackupAt.slice(0, 10))}` : 'Ще не зберігали'}</small></span>
        </button>
        <button onClick={() => file.current?.click()}>
          <Ico name="upload" size={22} width={1.8} />
          <span><b>Відновити з файлу</b><small>Замінить поточні дані</small></span>
        </button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={onFile} />
      </div>
      {sureRestore && (
        <div class="card confirm">
          <p>Замінити всі поточні дані копією {sureRestore.exportedAt ? `від ${dayMonth(sureRestore.exportedAt.slice(0, 10))}` : ''}? Товарів у копії: {sureRestore.products?.length ?? 0}.</p>
          <div class="two">
            <button class="btn-soft" onClick={() => setSureRestore(null)}>Скасувати</button>
            <button class="btn-big" style={{ height: '52px', fontSize: '15px', borderRadius: '16px' }} onClick={restore}>Відновити</button>
          </div>
        </div>
      )}
      {error && <p class="note" style={{ color: '#D2401F' }}>{error}</p>}

      <h2 class="set-title">Інше</h2>
      <div class="card set-list">
        <button class="danger" onClick={() => (sureWipe ? (act.wipe(), setSureWipe(false)) : setSureWipe(true))}>
          <Ico name="trash" size={22} width={1.8} />
          <span><b>{sureWipe ? 'Точно видалити все?' : 'Видалити всі дані'}</b><small>{sureWipe ? 'Натисніть ще раз. Спершу краще зберегти копію' : 'Товари, історію і налаштування'}</small></span>
        </button>
      </div>

      <p class="note" style={{ textAlign: 'center', paddingTop: '10px' }}>Комора · версія {__APP_VERSION__}</p>
    </main>
  );
}
