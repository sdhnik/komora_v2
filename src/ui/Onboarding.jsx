// Перший запуск: вхід через Google → день покупок → стартовий набір товарів.

import { useMemo, useState } from 'preact/hooks';
import { Ico, GoogleButton } from './components.jsx';
import { iconUrl, iconTint } from '../core/icons.js';
import { guessProduct } from '../core/catalog.js';
import { draftToProduct } from './ProductForm.jsx';
import { plural } from './format.js';

const STARTER = [
  ['Молочне та яйця', ['Молоко', 'Кефір', 'Йогурт', 'Сметана', 'Кисломолочний сир', 'Твердий сир', 'Вершкове масло', 'Яйця']],
  ['Хліб і крупи', ['Хліб', 'Гречка', 'Рис', 'Вівсяні пластівці', 'Макарони', 'Борошно', 'Цукор']],
  ['М’ясо і риба', ['Куряче філе', 'Фарш', 'Ковбаса', 'Риба']],
  ['Овочі', ['Картопля', 'Цибуля', 'Морква', 'Часник', 'Помідори', 'Огірки', 'Капуста', 'Перець солодкий', 'Зелень']],
  ['Фрукти', ['Банани', 'Яблука', 'Лимони', 'Апельсини']],
  ['Бакалія і напої', ['Олія', 'Сіль', 'Кава', 'Чай', 'Мед']],
  ['Побут', ['Туалетний папір', 'Миючий засіб', 'Губки', 'Мило', 'Пральний порошок']],
];
const ALL = STARTER.flatMap(([, names]) => names);

const DAYS = [[1, 'Пн', 'Понеділок'], [2, 'Вт', 'Вівторок'], [3, 'Ср', 'Середа'], [4, 'Чт', 'Четвер'], [5, 'Пт', 'Пʼятниця'], [6, 'Сб', 'Субота'], [7, 'Нд', 'Неділя']];
const DAY_ACC = { 1: 'понеділок', 2: 'вівторок', 3: 'середу', 4: 'четвер', 5: 'пʼятницю', 6: 'суботу', 7: 'неділю' };

const Float = ({ icon, style, size }) => (
  <div class="float" style={{ ...style, width: `${size}px`, height: `${size}px`, background: iconTint(icon) }}>
    <img src={iconUrl(icon)} alt="" style={{ width: `${size * 0.7}px`, height: `${size * 0.7}px` }} />
  </div>
);

const Dots = ({ step }) => (
  <div class="onb-dots" aria-label={`Крок ${step} з 3`}>{[1, 2, 3].map((i) => <i key={i} class={i <= step ? 'on' : ''} />)}</div>
);

export function Onboarding({ data, act }) {
  const [step, setStep] = useState(data.settings.google ? 'day' : 'login');
  const [day, setDay] = useState(data.settings.shoppingDay || 7);
  const [picked, setPicked] = useState([]);
  const [extra, setExtra] = useState([]); // свої назви, яких немає в наборі
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const signIn = () => {
    setError('');
    setBusy(true);
    act.connectGoogle()
      .then(async (r) => {
        if (r.products > 0) await act.saveSettings({ welcomed: true }); // дані вже є — одразу до списку
        else setStep('day');
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusy(false));
  };

  const join = () => {
    setError('');
    setBusy(true);
    act.joinShared().catch((err) => setError(err.message)).finally(() => setBusy(false));
  };

  const toggle = (name) => setPicked(picked.includes(name) ? picked.filter((x) => x !== name) : [...picked, name]);
  const query = q.trim().toLowerCase();
  const groups = useMemo(() => STARTER.map(([title, names]) => [title, names.filter((n) => !query || n.toLowerCase().includes(query))]).filter(([, n]) => n.length), [query]);
  const custom = q.trim();
  const canAddCustom = custom.length > 1 && ![...ALL, ...extra].some((n) => n.toLowerCase() === custom.toLowerCase());

  const finish = async (names) => {
    setBusy(true);
    try {
      await act.finishOnboarding(names.map((name) => draftToProduct({ ...guessProduct(name), name })));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (step === 'login') {
    return (
      <main class="screen no-tabs welcome">
        <div class="welcome-art" aria-hidden="true">
          <div class="ring" />
          <div class="core"><img src={`${import.meta.env.BASE_URL}icons/icon-512.png`} alt="" /></div>
          <Float icon="milk" size={76} style={{ left: '6%', top: '14%', transform: 'rotate(-8deg)' }} />
          <Float icon="bread" size={70} style={{ right: '6%', top: '10%', transform: 'rotate(7deg)' }} />
          <Float icon="cheese" size={64} style={{ left: '9%', bottom: '6%', transform: 'rotate(6deg)' }} />
          <Float icon="apple" size={72} style={{ right: '8%', bottom: '8%', transform: 'rotate(-6deg)' }} />
        </div>
        <h1 class="welcome-title">Комора</h1>
        <p class="welcome-sub">Список покупок, який складається сам.</p>
        <div class="welcome-points">
          <div><span><Ico name="plus" size={20} color="#FF6A3D" width={2} /></span>Позначте товари, які купуєте регулярно</div>
          <div><span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FF6A3D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M9 3v4M15 3v4" /></svg></span>Перед походом у магазин Комора скаже, що купити</div>
          <div><span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FF6A3D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l5-5 4 4 7-8" /><path d="M15 8h5v5" /></svg></span>З кожним тижнем вона помиляється рідше</div>
        </div>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '16px' }}>
          <GoogleButton busy={busy} onClick={signIn} />
          <button class="btn-ghost" style={{ height: '44px', color: '#3C423E' }} disabled={busy} onClick={join}>Мене запросили до спільної комори</button>
          <p class="g-note" style={{ textAlign: 'center', marginTop: '-6px' }}>Спершу відкрийте таблицю з листа-запрошення від Google</p>
          <p class="g-note" style={{ textAlign: 'center' }}>Дані зберігатимуться у вашому Google Drive, у таблиці «Комора». Інших ваших файлів програма не бачить. <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener">Докладніше</a></p>
          {error && <p class="note" style={{ color: '#D2401F', padding: 0, textAlign: 'center' }}>{error}</p>}
        </div>
      </main>
    );
  }

  if (step === 'day') {
    return (
      <main class="screen no-tabs onb">
        <Dots step={2} />
        <h1 class="onb-title">Коли ви ходите в магазин?</h1>
        <p class="onb-sub">Комора складатиме список до цього дня. Змінити можна в налаштуваннях.</p>
        <div class="card set-card">
          <div class="days7">
            {DAYS.map(([n, short, full]) => (
              <button key={n} class={day === n ? 'on' : ''} aria-pressed={day === n} aria-label={full} onClick={() => setDay(n)}>{short}</button>
            ))}
          </div>
          <small class="g-note">Щотижня в {DAY_ACC[day]}. Якщо магазин зачинено, ідіть напередодні: список той самий.</small>
        </div>
        <div class="onb-foot">
          <button class="btn-big" onClick={async () => { await act.saveSettings({ shoppingDay: day }); setStep('starter'); }}>Далі</button>
        </div>
      </main>
    );
  }

  const n = picked.length;
  return (
    <main class="screen no-tabs onb onb-starter">
      <Dots step={3} />
      <h1 class="onb-title">Що ви купуєте регулярно?</h1>
      <p class="onb-sub">Позначте товари. Упаковку й тривалість Комора підставить сама, змінити можна будь-коли.</p>
      <div class="search" style={{ padding: 0 }}>
        <label>
          <span style={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Пошук або свій товар</span>
          <Ico name="search" size={18} color="#6E736F" width={2} />
          <input type="search" placeholder="Пошук або свій товар" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        </label>
      </div>
      <div class="onb-scroll">
        {canAddCustom && (
          <button class="starter-add" onClick={() => { setExtra([...extra, custom]); setPicked([...picked, custom]); setQ(''); }}>
            <Ico name="plus" size={18} color="#E0532A" width={2.2} />Додати «{custom}»
          </button>
        )}
        {extra.length > 0 && !query && (
          <section>
            <h2 class="starter-h">Ваші</h2>
            <div class="starter-grid">{extra.map((name) => <Tile key={name} name={name} on={picked.includes(name)} onClick={() => toggle(name)} />)}</div>
          </section>
        )}
        {groups.map(([title, names]) => (
          <section key={title}>
            <h2 class="starter-h">{title}</h2>
            <div class="starter-grid">{names.map((name) => <Tile key={name} name={name} on={picked.includes(name)} onClick={() => toggle(name)} />)}</div>
          </section>
        ))}
        {error && <p class="note" style={{ color: '#D2401F' }}>{error}</p>}
      </div>
      <div class="onb-foot">
        <button class="btn-big" disabled={!n || busy} style={{ opacity: n ? 1 : 0.45 }} onClick={() => finish(picked)}>
          {busy ? 'Зачекайте…' : n ? `Додати ${n} ${plural(n, ['товар', 'товари', 'товарів'])}` : 'Позначте товари'}
        </button>
        <button class="btn-ghost" style={{ color: '#6E736F' }} disabled={busy} onClick={() => finish([])}>Пропустити</button>
      </div>
    </main>
  );
}

function Tile({ name, on, onClick }) {
  const icon = useMemo(() => guessProduct(name).icon, [name]);
  return (
    <button class={`starter-tile ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span class="starter-ico" style={{ background: iconTint(icon) }}><img src={iconUrl(icon)} alt="" loading="lazy" /></span>
      <span class="starter-name">{name}</span>
      {on && <span class="starter-check"><Ico name="check" size={12} color="#fff" width={3.2} /></span>}
    </button>
  );
}
