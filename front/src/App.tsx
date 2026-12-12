import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, TouchEvent } from 'react';
import liff from '@line/liff';
import { launchTarget, reservationEntryUrl } from './navigation';
import { errors, reservationApi } from './reservation-api';
import type { Band, LiveEvent, Reservation } from './reservation-api';
import { scopedResult } from './scoped-results';
import type { ScopedResults } from './scoped-results';
import './App.css';

const liffId = import.meta.env.VITE_TORIOKI_LIFF_ID;
const origin = import.meta.env.VITE_TORIOKI_API_ORIGIN;
const api = reservationApi(origin || window.location.origin);
let startup: Promise<void> | undefined;
type Invitation = { invitationId: string; expiresAt: number };
const menuOrder = ['events', 'mine', 'manage'] as const;
type Screen = typeof menuOrder[number];

const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const reservationDateTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
  hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
});

function PriceInput({ price }: { price?: number }) {
  return <label>チケット料金（円）
    <input name="price" type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" defaultValue={price} required />
  </label>;
}

async function signIn() {
  if (!liffId) throw new Error('ステージングの接続設定が必要です。');
  await liff.init({ liffId });
  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: location.href });
    return;
  }
  const idToken = liff.getIDToken();
  if (!idToken) throw new Error('LINEの認証情報を取得できませんでした。');
  await api.authenticate(idToken);
}

function App() {
  const [target, setTarget] = useState(() => launchTarget(new URL(location.href)));
  const [bands, setBands] = useState<Band[]>([]);
  const [follows, setFollows] = useState<Band[]>([]);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [managedEvents, setManagedEvents] = useState<LiveEvent[]>([]);
  const [event, setEvent] = useState<LiveEvent>();
  const [reservationResults, setReservationResults] = useState<ScopedResults<Reservation[]>>();
  const [screen, setScreen] = useState<Screen>('events');
  const swipeStart = useRef<{ x: number; y: number; screen: Screen } | null>(null);
  const [managedBand, setManagedBand] = useState('');
  const [managedEvent, setManagedEvent] = useState<LiveEvent>();
  const [invite, setInvite] = useState<Invitation & { inviteUrl: string }>();
  const [invitationResults, setInvitationResults] = useState<ScopedResults<Invitation[]>>();
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  function run(operation: () => Promise<void>) {
    setBusy(true);
    setStatus('');
    void operation().catch((error: unknown) => {
      setStatus(error instanceof Error ? error.message : '操作できませんでした。');
    }).finally(() => setBusy(false));
  }

  async function loadEvents(cursor?: string) {
    const result = await api.request<LiveEvent[]>('/events' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
    setEvents(previous => cursor ? [...previous, ...result.data] : result.data);
    setNext(result.next);
  }

  useEffect(() => {
    let cancelled = false;
    startup ??= signIn();
    void startup.then(async () => {
      if (cancelled || !liff.isLoggedIn()) return;
      const [bandResult, followResult] = await Promise.all([api.request<Band[]>('/bands'), api.request<Band[]>('/me/follows')]);
      if (cancelled) return;
      setBands(bandResult.data);
      setFollows(followResult.data);
      let entry = launchTarget(new URL(location.href));
      if (entry.kind === 'home') entry = target;
      setTarget(entry);
      if (entry.kind === 'event') setEvent((await api.request<LiveEvent>('/events/' + entry.id)).data);
      if (entry.kind === 'home') await loadEvents();
      setReady(true);
    }).catch((error: Error) => { if (!cancelled) setStatus(error.message); });
    return () => { cancelled = true; };
    // The initial launch target is captured before LIFF rewrites the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const eventsPath = '/bands/' + managedBand + '/events';
  const invitationsPath = '/bands/' + managedBand + '/invitations';
  const invitations = scopedResult(invitationResults, invitationsPath);
  const operatorPath = eventsPath + '/' + managedEvent?.eventId + '/reservations';
  async function refreshReservations(path: string) {
    setReservationResults(undefined);
    const { data } = await api.request<Reservation[]>(path);
    setReservationResults({ path, data });
  }
  function selectScreen(nextScreen: Screen) {
    setEvent(undefined);
    setTarget({ kind: 'home' });
    setScreen(nextScreen);
    if (nextScreen === 'events') run(() => loadEvents());
    if (nextScreen === 'mine') run(() => refreshReservations('/me/reservations'));
  }

  const canSwipe = target.kind === 'home' && !event && !busy;

  function startSwipe(touchEvent: TouchEvent<HTMLFieldSetElement>) {
    swipeStart.current = null;
    if (!canSwipe || touchEvent.touches.length !== 1) return;
    if (touchEvent.target instanceof Element && touchEvent.target.closest('input, select, textarea')) return;
    const touch = touchEvent.touches[0];
    swipeStart.current = { x: touch.clientX, y: touch.clientY, screen };
  }

  function finishSwipe(touchEvent: TouchEvent<HTMLFieldSetElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!canSwipe || !start || start.screen !== screen || touchEvent.touches.length !== 0) return;
    const touch = touchEvent.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const nextScreen = menuOrder[menuOrder.indexOf(screen) + (dx < 0 ? 1 : -1)];
    if (nextScreen) selectScreen(nextScreen);
  }
  async function refreshInvitations(path: string) {
    setInvitationResults(undefined);
    const { data } = await api.request<Invitation[]>(path);
    setInvitationResults({ path, data });
  }
  function submit(handler: (data: FormData) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      run(() => handler(data));
    };
  }
  const activeScreen = target.kind === 'invite' ? null : screen;
  const statusMessage = status || (!ready ? 'LINEに接続しています…' : busy ? '処理中…' : '');

  function eventButton(item: LiveEvent, action: () => Promise<void>) {
    return <li key={item.eventId}>
      <button className="event-link" onClick={() => run(action)}>
        <span className="event-date">
          <time dateTime={item.eventAt}>{new Intl.DateTimeFormat('ja-JP', {
            month: 'short', day: 'numeric', timeZone: 'Asia/Tokyo',
          }).format(new Date(item.eventAt))}</time>
        </span>
        <span className="event-info"><strong>{item.title}</strong><span>{item.venue} · {yen.format(item.price)}</span></span>
        <span className="event-arrow" aria-hidden="true">›</span>
      </button>
    </li>;
  }
  function reservationList(operator = false): ReactNode {
    const list = operator ? operatorPath : '/me/reservations';
    const reservations = scopedResult(reservationResults, list);
    if (!reservations) return null;
    if (reservations.length === 0) return <p>申し込みはありません。</p>;
    return <ul className="record-list">{reservations.map(item => {
      const base = operator ? operatorPath + '/' + item.reservationId : '/me/reservations/' + item.reservationId;
      return <li key={item.reservationId}>
        {!operator && <h3>{item.eventTitle ?? '公演名を取得できません'}</h3>}
        {!operator && item.eventAt && <p className="event-meta">
          <time dateTime={item.eventAt}>{reservationDateTime.format(new Date(item.eventAt))}</time>
        </p>}
        <p>{item.reservationName} · {item.quantity}枚{item.state === 'cancelled' ? '（取消済み）' : ''}</p>
        {item.state !== 'cancelled' && <>
          {operator && <form onSubmit={submit(async data => {
            await api.request(base, 'PATCH', { quantity: Number(data.get('quantity')) });
            await refreshReservations(list);
          })}>
            <label>枚数 <input type="number" name="quantity" min="1" defaultValue={item.quantity} required /></label>
            <button>枚数を変更</button>
          </form>}
          <button onClick={() => {
            if (!confirm('この取り置きを取り消しますか？')) return;
            run(async () => { await api.request(base + '/cancel', 'POST'); await refreshReservations(list); });
          }} className="button-danger">取り消す</button>
        </>}
      </li>;
    })}</ul>;
  }

  return <main className="reservation-app">
    <header className="app-header">
      <div className="app-header-inner">
        <span className="brand-mark" aria-hidden="true">♪</span>
        <h1>とりおき</h1>
      </div>
    </header>
    <div className="app-content">
      <p className="app-status" role="status">{statusMessage}</p>
      {ready && <fieldset
        disabled={busy}
        className={canSwipe ? 'swipe-menu' : undefined}
        onTouchStart={startSwipe}
        onTouchEnd={finishSwipe}
        onTouchCancel={() => { swipeStart.current = null; }}
      >
        <nav className="app-nav" aria-label="メニュー">
          <button aria-current={activeScreen === 'events' ? 'page' : undefined} onClick={() => selectScreen('events')}>公演を探す</button>
          <button aria-current={activeScreen === 'mine' ? 'page' : undefined} onClick={() => selectScreen('mine')}>取り置き</button>
          <button aria-current={activeScreen === 'manage' ? 'page' : undefined} onClick={() => selectScreen('manage')}>{bands.length ? '公演を管理' : 'バンドを登録'}</button>
        </nav>
        {target.kind === 'invite' && <section>
          <h2>バンド運営への招待</h2>
          <button onClick={() => run(async () => {
            await api.request('/invitations/' + target.id + '/accept', 'POST', { token: target.token });
            history.replaceState(null, '', '/');
            setTarget({ kind: 'home' });
            setBands((await api.request<Band[]>('/bands')).data);
            await loadEvents();
            setStatus('運営メンバーに加わりました。');
          })}>招待を承諾する</button>
        </section>}
        {target.kind !== 'invite' && screen === 'events' && (event ? <section>
          <button className="button-secondary back-button" onClick={() => run(async () => {
            setEvent(undefined); setTarget({ kind: 'home' }); await loadEvents();
          })}>‹ 公演一覧へ</button>
          <h2>{event.title}</h2>
          <p className="event-meta">{event.venue} · <time dateTime={event.eventAt}>{new Date(event.eventAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}</time></p>
          <p className="event-meta">チケット料金（1枚） {yen.format(event.price)}</p>
          <p className={event.canReserve ? "availability availability-open" : "availability"}>{event.canReserve ? `受付中 · 残り${event.remainingQuantity}枚` : errors[event.unavailableReason ?? ''] ?? '現在は申し込めません。'}</p>
          <button className="button-secondary" onClick={() => run(async () => {
            const following = follows.some(band => band.bandId === event.bandId);
            await api.request('/me/follows/' + event.bandId, following ? 'DELETE' : 'PUT');
            setFollows((await api.request<Band[]>('/me/follows')).data);
          })}>{follows.some(band => band.bandId === event.bandId) ? 'フォローを解除' : 'バンドをフォロー'}</button>
          {event.canReserve && <form onSubmit={submit(async data => {
            if (!confirm('この内容で取り置きを申し込みますか？')) return;
            await api.request('/events/' + event.eventId + '/reservations', 'POST', {
              reservationName: data.get('reservationName'), quantity: Number(data.get('quantity')),
            });
            setStatus('取り置きが成立しました。');
            setEvent((await api.request<LiveEvent>('/events/' + event.eventId)).data);
          })}>
            <label>取り置き名 <input name="reservationName" maxLength={100} required /></label>
            <label>枚数 <input type="number" name="quantity" min="1" max={event.remainingQuantity} defaultValue="1" required /></label>
            <button>取り置きを申し込む</button>
          </form>}
        </section> : <section>
          <h2>フォロー中の公演</h2>
          {events.length ? <ul className="event-list">{events.map(item => eventButton(item, async () => setEvent((await api.request<LiveEvent>('/events/' + item.eventId)).data)))}</ul> :
            <div className="empty-state">
              <strong>表示できる公演はありません</strong>
              <p>公演の共有リンクから、詳細を確認できます。</p>
            </div>}
          {next && <button onClick={() => run(() => loadEvents(next))}>さらに表示</button>}
        </section>)}
        {screen === 'mine' && <section><h2>取り置き</h2>{reservationList()}</section>}
        {screen === 'manage' && <section>
          <h2>公演管理</h2>
          <div className="management-group">
            <h3>バンドを登録</h3>
            <form onSubmit={submit(async data => {
              await api.request('/bands', 'POST', { displayName: data.get('displayName') });
              setBands((await api.request<Band[]>('/bands')).data);
            })}><label>バンド名 <input name="displayName" required /></label><button>登録</button></form>
          </div>
          {bands.length > 0 && <label className="band-picker">管理するバンド <select value={managedBand} onChange={change => {
            const id = change.target.value;
            setManagedBand(id); setManagedEvent(undefined); setInvite(undefined); setManagedEvents([]);
            if (id) run(async () => {
              const bandPath = '/bands/' + id;
              await Promise.all([
                api.request<LiveEvent[]>(bandPath + '/events').then(({ data }) => setManagedEvents(data)),
                refreshInvitations(bandPath + '/invitations'),
              ]);
            });
          }}><option value="">選択してください</option>{bands.map(band => <option value={band.bandId} key={band.bandId}>{band.displayName}</option>)}</select></label>}
          {managedBand && <>
            <div className="management-group">
              <h3>運営メンバーの招待</h3>
              <button onClick={() => run(async () => {
                const { data } = await api.request<NonNullable<typeof invite>>(invitationsPath, 'POST');
                setInvite(data);
                await refreshInvitations(invitationsPath);
              })}>運営への招待リンクを発行</button>
              {invite && <p><a href={reservationEntryUrl(invite.inviteUrl, liffId)}>発行した招待リンク</a></p>}
              <h4>有効な招待</h4>
              <button className="button-secondary" onClick={() => run(() => refreshInvitations(invitationsPath))}>招待一覧を更新</button>
              {invitations?.length === 0 && <p>有効な招待はありません。</p>}
              {invitations && <ul className="record-list">{invitations.map(item => <li key={item.invitationId}>
                <span>期限 {new Date(item.expiresAt).toLocaleString('ja-JP')} · {item.invitationId.slice(0, 8)}</span>{' '}
                <button onClick={() => run(async () => {
                  await api.request(invitationsPath + '/' + item.invitationId, 'DELETE');
                  if (invite?.invitationId === item.invitationId) setInvite(undefined);
                  await refreshInvitations(invitationsPath);
                })} className="button-danger">無効にする</button>
              </li>)}</ul>}
            </div>
            <div className="management-group">
              <h3>公演の下書き</h3>
              <form onSubmit={submit(async data => {
                const date = String(data.get('eventAt'));
                await api.request(eventsPath, 'POST', {
                  title: data.get('title'), venue: data.get('venue'), eventAt: new Date(date + '+09:00').toISOString(),
                  reservationDeadlineDate: data.get('deadline'), capacity: Number(data.get('capacity')),
                  price: Number(data.get('price') || NaN),
                });
                setManagedEvents((await api.request<LiveEvent[]>(eventsPath)).data);
              })}>
                <label>公演名 <input name="title" required /></label><label>会場 <input name="venue" required /></label>
                <label>公演日時 <input name="eventAt" type="datetime-local" required /></label>
                <label>締切日 <input name="deadline" type="date" required /></label>
                <label>上限枚数 <input name="capacity" type="number" min="1" required /></label>
                <PriceInput />
                <button>下書きを作成</button>
              </form>
            </div>
            <div className="management-group">
              <h3>登録済みの公演</h3>
              {managedEvents.length === 0 && <p>登録済みの公演はありません。</p>}
              <ul className="event-list">{managedEvents.map(item => eventButton(item, async () => {
                setManagedEvent(item); await refreshReservations(eventsPath + '/' + item.eventId + '/reservations');
              }))}</ul>
              {managedEvent && <section>
                <h3>{managedEvent.title}の取り置き</h3>
                <form key={managedEvent.eventId} onSubmit={submit(async data => {
                  const { data: updated } = await api.request<LiveEvent>(eventsPath + '/' + managedEvent.eventId, 'PATCH', {
                    price: Number(data.get('price') || NaN),
                  });
                  setManagedEvent(updated);
                  setManagedEvents(previous => previous.map(item => item.eventId === updated.eventId ? updated : item));
                  setStatus('チケット料金を保存しました。');
                })}>
                  <PriceInput price={managedEvent.price} />
                  <button>チケット料金を保存</button>
                </form>
                {managedEvent.publicationState !== 'published' && <button onClick={() => run(async () => {
                  setManagedEvent((await api.request<LiveEvent>(eventsPath + '/' + managedEvent.eventId + '/publish', 'POST')).data);
                  setManagedEvents((await api.request<LiveEvent[]>(eventsPath)).data);
                })}>公演を公開</button>}
                {managedEvent.shareUrl && <a href={reservationEntryUrl(managedEvent.shareUrl, liffId)}>公演の共有リンク</a>}
                {reservationList(true)}
              </section>}
            </div>
          </>}
        </section>}
      </fieldset>}
    </div>
  </main>;
}

export default App;
