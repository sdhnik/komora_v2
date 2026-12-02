// Налаштування → Спільна комора: учасники, запрошення, приєднання до чужої, вихід.

import { useEffect, useState } from 'preact/hooks';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SharedCard({ data, members, act }) {
  const g = data.settings.google;
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sureJoin, setSureJoin] = useState(false);
  const [sureLeave, setSureLeave] = useState(false);

  useEffect(() => { act.loadMembers().catch(() => {}); }, [g.sheetId]);

  const me = g.email.toLowerCase();
  const owner = members.find((m) => m.role === 'owner');
  const iOwn = !owner || owner.email.toLowerCase() === me;
  const others = members.filter((m) => m.email.toLowerCase() !== me);

  const run = (what, fn) => {
    setError('');
    setBusy(what);
    return fn().catch((err) => setError(err.message)).finally(() => setBusy(''));
  };

  return (
    <div class="card set-card">
      <div>
        <b>{others.length ? `Разом з вами: ${others.length}` : 'Лише ви'}</b>
        <small>Усі учасники бачать один список і запаси. Купив хтось один — товар зникає в усіх.</small>
      </div>

      {members.length > 0 && (
        <div class="members">
          {members.map((m) => {
            const mine = m.email.toLowerCase() === me;
            return (
              <div key={m.id} class="member">
                <span class="avatar">{(m.name || m.email).slice(0, 1).toUpperCase()}</span>
                <div><b>{m.name || m.email}{mine ? ' (ви)' : ''}</b><small>{m.role === 'owner' ? 'власник' : 'учасник'} · {m.email}</small></div>
                {iOwn && !mine && m.role !== 'owner' && (
                  <button class="member-x" aria-label={`Забрати доступ: ${m.email}`} disabled={!!busy} onClick={() => run('remove', () => act.removeMember(m))}>×</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div class="invite">
        <input type="email" inputmode="email" autocomplete="email" placeholder="Пошта Google людини" value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
        <button class="btn" disabled={!EMAIL.test(email.trim()) || !!busy} onClick={() => run('invite', () => act.invite(email).then(() => setEmail('')))}>{busy === 'invite' ? '…' : 'Запросити'}</button>
      </div>
      <p class="g-note">Людина отримає лист від Google. Їй треба: 1) один раз відкрити таблицю з листа, інакше Google її не покаже; 2) відкрити Комору, увійти через Google і вибрати «Мене запросили до спільної комори».</p>

      {error && <p class="note" style={{ color: '#D2401F', padding: 0 }}>{error}</p>}

      {sureJoin ? (
        <div class="confirm join-confirm">
          <p>Товари на цьому телефоні буде замінено спільними. Ваша таблиця «Комора» залишиться в Google Drive.</p>
          <div class="two">
            <button class="btn-soft" onClick={() => setSureJoin(false)}>Скасувати</button>
            <button class="btn-dark" disabled={!!busy} onClick={() => run('join', act.joinShared).then(() => setSureJoin(false))}>{busy === 'join' ? 'Зачекайте…' : 'Вибрати таблицю'}</button>
          </div>
        </div>
      ) : (
        <div class="set-list" style={{ margin: '4px -4px 0' }}>
          <button onClick={() => (data.products.length ? setSureJoin(true) : run('join', act.joinShared))} disabled={!!busy}>
            <span><b>Приєднатися до іншої спільної комори</b><small>Якщо вас запросили</small></span>
          </button>
          {!iOwn && (
            <button class="danger" disabled={!!busy} onClick={() => (sureLeave ? run('leave', act.leaveShared) : setSureLeave(true))}>
              <span><b>{sureLeave ? 'Точно вийти?' : 'Вийти зі спільної комори'}</b><small>{sureLeave ? 'Натисніть ще раз' : 'Дані на телефоні залишаться'}</small></span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
