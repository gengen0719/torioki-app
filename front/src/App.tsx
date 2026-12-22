import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, TouchEvent } from 'react';
import liff from '@line/liff';
import { launchTarget, reservationEntryUrl, resolveInitialMode } from './navigation';
import type { Mode } from './navigation';
import { errors, reservationApi } from './reservation-api';
import type { Band, LiveEvent, Reservation } from './reservation-api';
import { scopedResult } from './scoped-results';
import type { ScopedResults } from './scoped-results';
import { Reception, SelfCheckIn } from './CheckIn';
import { EventImageInput } from './EventImageInput';
import { resizeEventImage } from './event-image';
import './App.css';

const liffId = import.meta.env.VITE_TORIOKI_LIFF_ID;
const origin = import.meta.env.VITE_TORIOKI_API_ORIGIN;
const api = reservationApi(origin || window.location.origin);
let startup: Promise<void> | undefined;
type Invitation = { invitationId: string; expiresAt: number };
type ListPosition = { triggerId: string; scrollY: number };
const menuOrder = ['events', 'mine'] as const;
type Screen = typeof menuOrder[number];

const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const reservationDateTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
  hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
});

function PriceInput({ price }: { price?: number }) {
  return <label>チケット料金（円）
    <input name="price" type="number" inputMode="numeric" min="0" max={Number.MAX_SAFE_INTEGER} step="1" defaultValue={price} required />
  </label>;
}

function ShareLink({ url, label }: { url: string; label: string }) {
  const [feedback, setFeedback] = useState('');
  const [showUrl, setShowUrl] = useState(false);
  const canShare = typeof navigator.share === 'function';

  async function share() {
    setFeedback('');
    if (canShare) {
      try {
        await navigator.share({ title: label, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('リンクをコピーしました。');
    } catch {
      setShowUrl(true);
    }
  }

  return <div className="share-link">
    <button className="button-secondary" type="button" onClick={() => void share()}>{label}{canShare ? 'を共有' : 'をコピー'}</button>
    {showUrl && <label>{label} <input value={url} readOnly onFocus={event => event.currentTarget.select()} /></label>}
    <span role="status">{feedback}</span>
  </div>;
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

async function uploadImage(bandId: string, file: File) {
  const { contentType, data } = await resizeEventImage(file);
  const { data: uploaded } = await api.request<{ imageUrl: string }>(
    '/bands/' + bandId + '/event-images', 'POST', { contentType, data },
  );
  return uploaded.imageUrl;
}

function EventImage({ event }: { event: LiveEvent }) {
  return event.imageUrl ? <img className="event-image-hero" src={event.imageUrl} alt={event.title} /> : null;
}

function App() {
  const [target, setTarget] = useState(() => launchTarget(new URL(location.href)));
  const [mode, setMode] = useState<Mode>(null);
  const [bands, setBands] = useState<Band[]>([]);
  const [follows, setFollows] = useState<Band[]>([]);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [managedEvents, setManagedEvents] = useState<LiveEvent[]>();
  const [event, setEvent] = useState<LiveEvent>();
  const [personalReservations, setPersonalReservations] = useState<Reservation[]>();
  const [operatorReservations, setOperatorReservations] = useState<ScopedResults<Reservation[]>>();
  const [screen, setScreen] = useState<Screen>('events');
  const swipeStart = useRef<{ x: number; y: number; screen: Screen } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const bandDialog = useRef<HTMLDialogElement>(null);
  const returnToEvent = useRef<ListPosition | null>(null);
  const pendingFocus = useRef<'heading' | ListPosition | null>(null);
  const hasEventList = useRef(false);
  const [managedBand, setManagedBand] = useState('');
  const [managedEvent, setManagedEvent] = useState<LiveEvent>();
  const [draftImageReset, setDraftImageReset] = useState(0);
  const [invite, setInvite] = useState<Invitation & { inviteUrl: string }>();
  const [invitationResults, setInvitationResults] = useState<ScopedResults<Invitation[]>>();
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [registeringBand, setRegisteringBand] = useState(false);
  const [bandRegistrationError, setBandRegistrationError] = useState('');
  const [startupAttempt, setStartupAttempt] = useState(0);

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
    hasEventList.current = true;
  }

  async function loadFollows() {
    const { data } = await api.request<Band[]>('/me/follows');
    setFollows(data);
  }

  useLayoutEffect(() => {
    const destination = pendingFocus.current;
    if (!destination) return;
    pendingFocus.current = null;
    if (destination === 'heading') {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      (document.getElementById(destination.triggerId) ?? heading.current)?.focus({ preventScroll: true });
      window.scrollTo(0, destination.scrollY);
    }
  });

  const eventsPath = '/bands/' + managedBand + '/events';
  const invitationsPath = '/bands/' + managedBand + '/invitations';
  const invitations = scopedResult(invitationResults, invitationsPath);
  const operatorPath = eventsPath + '/' + managedEvent?.eventId + '/reservations';
  async function refreshReservations(path: string) {
    const { data } = await api.request<Reservation[]>(path);
    if (path === '/me/reservations') setPersonalReservations(data);
    else setOperatorReservations({ path, data });
  }

  async function loadManagedBand(id: string, eventId?: string) {
    const bandPath = '/bands/' + id;
    const results = await Promise.allSettled([
      api.request<LiveEvent[]>(bandPath + '/events').then(async ({ data }) => {
        setManagedEvents(data);
        const selected = data.find(item => item.eventId === eventId);
        if (selected) {
          setManagedEvent(selected);
          await refreshReservations(bandPath + '/events/' + selected.eventId + '/reservations');
        }
      }),
      refreshInvitations(bandPath + '/invitations'),
    ]);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }

  useEffect(() => {
    let cancelled = false;
    startup ??= signIn();
    void startup.then(async () => {
      if (cancelled || !liff.isLoggedIn()) return;
      let entry = launchTarget(new URL(location.href));
      if (entry.kind === 'home') entry = target;
      setTarget(entry);
      if (entry.kind === 'check-in' || entry.kind === 'reception') {
        setReady(true);
        return;
      }
      const { data: managedBands } = await api.request<Band[]>('/bands');
      if (cancelled) return;
      setBands(managedBands);
      const initialMode = resolveInitialMode(entry, managedBands.length > 0);
      setMode(initialMode);
      if (entry.kind === 'manage') {
        setManagedBand(entry.bandId);
        await loadManagedBand(entry.bandId, entry.id);
      } else if (initialMode === 'admin' && managedBands.length === 1) {
        const id = managedBands[0].bandId;
        setManagedBand(id);
        await loadManagedBand(id);
      }
      if (initialMode === 'attendee') {
        await Promise.all([loadFollows(), entry.kind === 'event'
          ? api.request<LiveEvent>('/events/' + entry.id).then(({ data }) => { if (!cancelled) setEvent(data); })
          : loadEvents()]);
      }
      if (!cancelled) setReady(true);
    }).catch((error: unknown) => {
      if (!cancelled) setStatus(error instanceof Error ? error.message : '接続できませんでした。');
    });
    return () => { cancelled = true; };
    // The initial launch target is captured before LIFF rewrites the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupAttempt]);

  function resetManagedBand(id: string) {
    setManagedBand(id);
    setManagedEvent(undefined);
    setInvite(undefined);
    setManagedEvents(undefined);
  }

  function selectBand(id: string) {
    resetManagedBand(id);
    if (id) run(() => loadManagedBand(id));
  }

  async function openMode(nextMode: 'attendee' | 'admin', availableBands = bands) {
    history.replaceState(null, '', '/' + nextMode);
    pendingFocus.current = 'heading';
    returnToEvent.current = null;
    swipeStart.current = null;
    setEvent(undefined);
    setManagedEvent(undefined);
    setTarget({ kind: nextMode });
    setMode(nextMode);
    setScreen('events');
    if (nextMode === 'attendee') {
      await Promise.all([loadFollows(), hasEventList.current ? undefined : loadEvents()]);
    } else {
      const id = availableBands.length === 1 ? availableBands[0].bandId : managedBand;
      if (id) {
        if (id !== managedBand) resetManagedBand(id);
        await loadManagedBand(id);
      }
    }
  }

  function selectScreen(nextScreen: Screen) {
    if (nextScreen === screen && !event && (nextScreen !== 'events' || hasEventList.current)) {
      window.scrollTo(0, 0);
      return;
    }
    pendingFocus.current = 'heading';
    returnToEvent.current = null;
    setEvent(undefined);
    setTarget({ kind: 'attendee' });
    setScreen(nextScreen);
    setStatus('');
    if (nextScreen === 'events' && !hasEventList.current) run(() => loadEvents());
    if (nextScreen === 'mine') run(() => refreshReservations('/me/reservations'));
  }

  function returnToList() {
    pendingFocus.current = returnToEvent.current ?? 'heading';
    returnToEvent.current = null;
    setEvent(undefined);
    setManagedEvent(undefined);
    setTarget({ kind: mode === 'admin' ? 'admin' : 'attendee' });
    setStatus('');
    if (mode === 'attendee' && !hasEventList.current) run(() => loadEvents());
  }

  const canSwipe = mode === 'attendee' && !event && !busy;

  function startSwipe(touchEvent: TouchEvent<HTMLFieldSetElement>) {
    swipeStart.current = null;
    if (!canSwipe || touchEvent.touches.length !== 1) return;
    if (touchEvent.target instanceof Element && touchEvent.target.closest('form, input, select, textarea, summary, a, .share-link')) return;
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
    const { data } = await api.request<Invitation[]>(path);
    setInvitationResults({ path, data });
  }
  function submit(handler: (data: FormData, form: HTMLFormElement) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      run(() => handler(data, form));
    };
  }

  async function registerBand(data: FormData, form: HTMLFormElement, onRegistered?: () => void) {
    const { data: band } = await api.request<Band>('/bands', 'POST', { displayName: data.get('displayName') });
    form.reset();
    const { data: registeredBands } = await api.request<Band[]>('/bands');
    setBands(registeredBands);
    resetManagedBand(band.bandId);
    try {
      await loadManagedBand(band.bandId);
      setStatus('バンドを登録しました。');
    } finally {
      onRegistered?.();
    }
  }

  function submitBandDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (registeringBand) return;
    const form = event.currentTarget;
    const dialog = bandDialog.current;
    setStatus('');
    setBandRegistrationError('');
    setRegisteringBand(true);
    void registerBand(new FormData(form), form, () => dialog?.close()).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : '操作できませんでした。';
      if (dialog?.open) setBandRegistrationError(message);
      else setStatus(message);
    }).finally(() => setRegisteringBand(false));
  }

  async function saveManagedImage(eventId: string, imageUrl: string | null) {
    const { data: updated } = await api.request<LiveEvent>(eventsPath + '/' + eventId, 'PATCH', { imageUrl });
    setManagedEvent(updated);
    setManagedEvents(previous => previous?.map(item => item.eventId === updated.eventId ? updated : item));
    setEvents(previous => previous.map(item => item.eventId === updated.eventId
      ? { ...item, imageUrl: updated.imageUrl } : item));
    setStatus(imageUrl ? '公演画像を保存しました。' : '公演から画像を外しました。');
  }

  const statusMessage = status || (!ready ? 'LINEに接続しています…' : busy ? '処理中…' : '');

  function eventButton(item: LiveEvent, operator = false) {
    const triggerId = `${operator ? 'managed' : 'followed'}-event-${item.eventId}`;
    return <li key={item.eventId}>
      <button id={triggerId} className={item.imageUrl ? 'event-link event-link-with-image' : 'event-link'} onClick={() => {
        const position = { triggerId, scrollY: window.scrollY };
        run(async () => {
          const detail = operator ? item : (await api.request<LiveEvent>('/events/' + item.eventId)).data;
          returnToEvent.current = position;
          pendingFocus.current = 'heading';
          if (operator) {
            setManagedEvent(detail);
            await refreshReservations(eventsPath + '/' + detail.eventId + '/reservations');
          } else setEvent(detail);
        });
      }}>
        {item.imageUrl && <img className="event-image-thumbnail" src={item.imageUrl} alt="" loading="lazy" />}
        <span className="event-date">
          <time dateTime={item.eventAt}>{new Intl.DateTimeFormat('ja-JP', {
            month: 'short', day: 'numeric', timeZone: 'Asia/Tokyo',
          }).format(new Date(item.eventAt))}</time>
        </span>
        <span className="event-info">
          <strong>{item.title}</strong>
          <span>{item.venue} · {yen.format(item.price)}</span>
          {operator && <span>{item.publicationState === 'published' ? '公開済み' : '下書き'}</span>}
        </span>
        <span className="event-arrow" aria-hidden="true">›</span>
      </button>
    </li>;
  }
  function reservationList(operator = false): ReactNode {
    const list = operator ? operatorPath : '/me/reservations';
    const reservations = operator ? scopedResult(operatorReservations, list) : personalReservations;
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
        {item.state === 'active' && <p className="event-meta">受付番号 {item.reservationId.slice(0, 8)}</p>}
        {item.checkIn && <p>来場受付済み {item.checkIn.count} / {item.quantity}名</p>}
        {item.state !== 'cancelled' && !item.checkIn && <>
          {operator && <form onSubmit={submit(async data => {
            await api.request(base, 'PATCH', { quantity: Number(data.get('quantity')) });
            await refreshReservations(list);
          })}>
            <label>枚数 <input type="number" name="quantity" inputMode="numeric" min="1" defaultValue={item.quantity} required /></label>
            <button>枚数を変更</button>
          </form>}
          <button onClick={() => {
            if (!confirm(`${item.reservationName}（${item.quantity}枚）の取り置きを取り消しますか？`)) return;
            run(async () => {
              await api.request(base + '/cancel', 'POST');
              await refreshReservations(list);
              setStatus('取り置きを取り消しました。');
            });
          }} className="button-danger">取り消す</button>
        </>}
      </li>;
    })}</ul>;
  }

  if (ready && target.kind === 'reception') {
    return <Reception api={api} eventId={target.id} bandId={target.bandId} liffId={liffId} />;
  }
  if (ready && target.kind === 'check-in') {
    return <SelfCheckIn api={api} eventId={target.id} token={target.token} />;
  }

  return <main className="reservation-app">
    <header className="app-header">
      <div className="app-header-inner">
        <span className="brand-mark" aria-hidden="true">♪</span>
        <h1>とりおき</h1>
        {ready && mode === 'admin' && <>
          <span className="role-badge">管理者</span>
          <button className="role-switch" disabled={busy} onClick={() => run(() => openMode('attendee'))}>参加者画面へ</button>
        </>}
        {ready && mode === 'attendee' && bands.length > 0 &&
          <button className="role-switch" disabled={busy} onClick={() => run(() => openMode('admin'))}>管理者画面へ</button>}
      </div>
    </header>
    <div className="app-content">
      {!ready && <>
        <p className="app-status" role="status">{statusMessage}</p>
        {status && <button onClick={() => {
          startup = undefined;
          setStatus('');
          setStartupAttempt(attempt => attempt + 1);
        }}>再試行</button>}
      </>}
      {ready && <fieldset
        disabled={busy}
        className={canSwipe ? 'swipe-menu' : undefined}
        onTouchStart={canSwipe ? startSwipe : undefined}
        onTouchEnd={canSwipe ? finishSwipe : undefined}
        onTouchCancel={canSwipe ? () => { swipeStart.current = null; } : undefined}
      >
        <div className={mode === 'attendee' ? 'app-toolbar' : undefined}>
          {mode === 'attendee' && <nav className="app-nav" aria-label="参加者メニュー">
            <button aria-current={screen === 'events' ? 'page' : undefined} onClick={() => selectScreen('events')}>公演を探す</button>
            <button aria-current={screen === 'mine' ? 'page' : undefined} onClick={() => selectScreen('mine')}>取り置き</button>
          </nav>}
          <p className="app-status" role="status">{statusMessage}</p>
        </div>
        {mode === 'select' && <section>
          <h2>どちらの画面を開きますか？</h2>
          <div className="role-choices">
            <button onClick={() => run(() => openMode('attendee'))}>参加者として開く</button>
            <button className="button-secondary" onClick={() => run(() => openMode('admin'))}>管理者として開く</button>
          </div>
        </section>}
        {target.kind === 'invite' && <section>
          <h2>バンド運営への招待</h2>
          <button onClick={() => run(async () => {
            await api.request('/invitations/' + target.id + '/accept', 'POST', { token: target.token });
            const { data: managedBands } = await api.request<Band[]>('/bands');
            setBands(managedBands);
            await openMode('admin', managedBands);
            setStatus('運営メンバーに加わりました。');
          })}>招待を承諾する</button>
        </section>}
        {mode === 'attendee' && screen === 'events' && (event ? <section>
          <button className="button-secondary back-button" onClick={returnToList}>‹ 公演一覧へ</button>
          <h2 ref={heading} tabIndex={-1}>{event.title}</h2>
          <p className="event-meta">{event.venue} · <time dateTime={event.eventAt}>{reservationDateTime.format(new Date(event.eventAt))}</time></p>
          <p className="event-meta">チケット料金（1枚） {yen.format(event.price)}</p>
          <EventImage event={event} />
          <p className={event.canReserve ? "availability availability-open" : "availability"}>{event.canReserve ? `受付中 · 残り${event.remainingQuantity}枚` : errors[event.unavailableReason ?? ''] ?? '現在は申し込めません。'}</p>
          <button className="button-secondary" onClick={() => run(async () => {
            const following = follows.some(band => band.bandId === event.bandId);
            await api.request('/me/follows/' + event.bandId, following ? 'DELETE' : 'PUT');
            hasEventList.current = false;
            await loadFollows();
          })}>{follows.some(band => band.bandId === event.bandId) ? 'フォローを解除' : 'バンドをフォロー'}</button>
          {event.canReserve && <form onSubmit={submit(async data => {
            const quantity = Number(data.get('quantity'));
            if (!confirm(`「${event.title}」の取り置きを${quantity}枚申し込みますか？`)) return;
            await api.request('/events/' + event.eventId + '/reservations', 'POST', {
              reservationName: data.get('reservationName'), quantity,
            });
            setStatus('取り置きが成立しました。');
            setEvent((await api.request<LiveEvent>('/events/' + event.eventId)).data);
          })}>
            <label>取り置き名 <input name="reservationName" enterKeyHint="next" maxLength={100} required /></label>
            <label>枚数 <input type="number" name="quantity" inputMode="numeric" min="1" max={event.remainingQuantity} defaultValue="1" required /></label>
            <button>取り置きを申し込む</button>
          </form>}
        </section> : <section>
          <div className="section-heading">
            <h2 ref={heading} tabIndex={-1}>フォロー中の公演</h2>
            <button className="button-secondary" aria-label="一覧を更新" onClick={() => run(() => loadEvents())}>更新</button>
          </div>
          {events.length ? <ul className="event-list">{events.map(item => eventButton(item))}</ul> : !busy &&
            <div className="empty-state">
              <strong>表示できる公演はありません</strong>
              <p>公演の共有リンクから、詳細を確認できます。</p>
            </div>}
          {next && <button onClick={() => run(() => loadEvents(next))}>さらに表示</button>}
        </section>)}
        {mode === 'attendee' && screen === 'mine' && <section>
          <div className="section-heading">
            <h2 ref={heading} tabIndex={-1}>取り置き</h2>
            <button className="button-secondary" aria-label="一覧を更新" onClick={() => run(() => refreshReservations('/me/reservations'))}>更新</button>
          </div>
          {reservationList()}
        </section>}
        {mode === 'attendee' && bands.length === 0 && <footer className="attendee-footer">
          <button className="button-secondary" onClick={() => run(() => openMode('admin'))}>バンド運営を始める（バンドを登録）</button>
        </footer>}
        {mode === 'admin' && (managedEvent ? <section>
          <button className="button-secondary back-button" onClick={returnToList}>‹ 登録済みの公演へ</button>
          <h2 ref={heading} tabIndex={-1}>{managedEvent.title}</h2>
          <p className="event-meta">{managedEvent.publicationState === 'published' ? '公開済み' : '下書き'}</p>
          <EventImage event={managedEvent} />
          <div className="action-row">
            {managedEvent.publicationState !== 'published' && <button onClick={() => {
              if (!confirm(`「${managedEvent.title}」を公開しますか？`)) return;
              run(async () => {
                const { data: published } = await api.request<LiveEvent>(eventsPath + '/' + managedEvent.eventId + '/publish', 'POST');
                setManagedEvent(published);
                setManagedEvents(previous => previous?.map(item => item.eventId === published.eventId ? published : item));
                setStatus('公演を公開しました。');
              });
            }}>公演を公開</button>}
            {managedEvent.publicationState === 'published' &&
              <a className="open-reception" href={'/events/' + managedEvent.eventId + '/reception/' + managedBand}>当日受付を開く →</a>}
            {managedEvent.shareUrl && <ShareLink key={managedEvent.shareUrl} url={reservationEntryUrl(managedEvent.shareUrl, liffId)} label="公演リンク" />}
          </div>
          <details className="management-group management-panel">
            <summary>チケット料金を変更</summary>
            <form key={managedEvent.eventId} onSubmit={submit(async data => {
              const { data: updated } = await api.request<LiveEvent>(eventsPath + '/' + managedEvent.eventId, 'PATCH', {
                price: Number(data.get('price') || NaN),
              });
              setManagedEvent(updated);
              setManagedEvents(previous => previous?.map(item => item.eventId === updated.eventId ? updated : item));
              setStatus('チケット料金を保存しました。');
            })}>
              <PriceInput price={managedEvent.price} />
              <button>チケット料金を保存</button>
            </form>
          </details>
          <details className="management-group management-panel">
            <summary>{managedEvent.imageUrl ? '公演画像を変更' : '公演画像を設定'}</summary>
            <form key={managedEvent.eventId + ':' + (managedEvent.imageUrl ?? '')} onSubmit={submit(async data => {
              const file = data.get('image');
              if (!(file instanceof File)) return;
              await saveManagedImage(managedEvent.eventId, await uploadImage(managedBand, file));
            })}>
              <EventImageInput required />
              <button type="submit">公演画像を保存</button>
            </form>
            {managedEvent.imageUrl && <div className="panel-body">
              <button className="button-danger" type="button" onClick={() => {
                if (!confirm('公演から画像を外しますか？')) return;
                run(() => saveManagedImage(managedEvent.eventId, null));
              }}>公演から画像を外す</button>
            </div>}
          </details>
          <div className="management-group">
            <div className="section-heading">
              <h3>取り置き一覧</h3>
              <button className="button-secondary" aria-label="一覧を更新" onClick={() => run(() => refreshReservations(operatorPath))}>更新</button>
            </div>
            {reservationList(true)}
          </div>
        </section> : <section>
          <h2 ref={heading} tabIndex={-1}>{bands.length ? '公演管理' : 'バンドを登録'}</h2>
          {bands.length ? <div className="band-picker">
            <div className="band-picker-header">
              <label htmlFor="managed-band">管理するバンド</label>
              <button type="button" className="button-secondary" aria-haspopup="dialog" onClick={() => {
                bandDialog.current?.querySelector('form')?.reset();
                setBandRegistrationError('');
                bandDialog.current?.showModal();
              }}>バンドを追加</button>
            </div>
            <select id="managed-band" value={managedBand} onChange={change => selectBand(change.target.value)}>
              <option value="">選択してください</option>{bands.map(band => <option value={band.bandId} key={band.bandId}>{band.displayName}</option>)}
            </select>
          </div> : <details className="management-panel" open>
            <summary>バンド情報</summary>
            <form onSubmit={submit(registerBand)}><label>バンド名 <input name="displayName" required /></label><button type="submit">登録</button></form>
          </details>}
          {managedBand && <div className="management-group">
            <details className="management-panel" key={'draft-' + managedBand}>
              <summary>公演の下書きを作成</summary>
              <form onSubmit={submit(async (data, form) => {
                const date = String(data.get('eventAt'));
                const eventAt = new Date(date + '+09:00').toISOString();
                const file = data.get('image');
                const imageUrl = file instanceof File && file.name ? await uploadImage(managedBand, file) : undefined;
                await api.request(eventsPath, 'POST', {
                  title: data.get('title'), venue: data.get('venue'), eventAt,
                  reservationDeadlineDate: data.get('deadline'), capacity: Number(data.get('capacity')),
                  price: Number(data.get('price') || NaN),
                  imageUrl,
                });
                form.reset();
                setDraftImageReset(previous => previous + 1);
                setManagedEvents((await api.request<LiveEvent[]>(eventsPath)).data);
                setStatus('公演の下書きを作成しました。');
              })}>
                <label>公演名 <input name="title" enterKeyHint="next" required /></label>
                <label>会場 <input name="venue" enterKeyHint="next" required /></label>
                <label>公演日時 <input name="eventAt" type="datetime-local" required /></label>
                <label>締切日 <input name="deadline" type="date" required /></label>
                <label>上限枚数 <input name="capacity" type="number" inputMode="numeric" min="1" required /></label>
                <PriceInput />
                <EventImageInput key={draftImageReset} />
                <button>下書きを作成</button>
              </form>
            </details>
            <details className="management-panel" key={'invite-' + managedBand}>
              <summary>運営メンバーを招待</summary>
              <div className="panel-body">
                <button onClick={() => run(async () => {
                  const { data } = await api.request<NonNullable<typeof invite>>(invitationsPath, 'POST');
                  setInvite(data);
                  await refreshInvitations(invitationsPath);
                })}>運営への招待リンクを発行</button>
                {invite && <ShareLink key={invite.invitationId} url={reservationEntryUrl(invite.inviteUrl, liffId)} label="招待リンク" />}
                <h4>有効な招待</h4>
                <button className="button-secondary" onClick={() => run(() => refreshInvitations(invitationsPath))}>招待一覧を更新</button>
                {invitations?.length === 0 && <p>有効な招待はありません。</p>}
                {invitations && <ul className="record-list">{invitations.map(item => <li key={item.invitationId}>
                  <span>期限 {new Date(item.expiresAt).toLocaleString('ja-JP')} · {item.invitationId.slice(0, 8)}</span>{' '}
                  <button onClick={() => {
                    if (!confirm('この招待リンクを無効にしますか？')) return;
                    run(async () => {
                      await api.request(invitationsPath + '/' + item.invitationId, 'DELETE');
                      if (invite?.invitationId === item.invitationId) setInvite(undefined);
                      await refreshInvitations(invitationsPath);
                      setStatus('招待リンクを無効にしました。');
                    });
                  }} className="button-danger">無効にする</button>
                </li>)}</ul>}
              </div>
            </details>
          </div>}
          {managedBand && <div className="management-group">
            <div className="section-heading">
              <h3>登録済みの公演</h3>
              <button className="button-secondary" aria-label="一覧を更新" onClick={() => run(() => loadManagedBand(managedBand))}>更新</button>
            </div>
            {managedEvents?.length === 0 && <p>登録済みの公演はありません。</p>}
            <ul className="event-list">{managedEvents?.map(item => eventButton(item, true))}</ul>
          </div>}
          {bands.length > 0 && <dialog ref={bandDialog} className="band-dialog" aria-labelledby="add-band-title"
            onCancel={event => { if (registeringBand) event.preventDefault(); }}
            onClick={event => {
              if (event.target === event.currentTarget && !registeringBand) event.currentTarget.close();
            }}
          >
            <div className="band-dialog-content">
              <h3 id="add-band-title">バンドを追加</h3>
              <form onSubmit={submitBandDialog}>
                <label>バンド名 <input name="displayName" required readOnly={registeringBand} /></label>
                {bandRegistrationError && <p className="app-status" role="alert">{bandRegistrationError}</p>}
                <div className="band-dialog-actions">
                  <button type="button" className="button-secondary" disabled={registeringBand} onClick={() => bandDialog.current?.close()}>キャンセル</button>
                  <button type="submit" disabled={registeringBand}>{registeringBand ? '登録中…' : '登録'}</button>
                </div>
              </form>
            </div>
          </dialog>}
        </section>)}
      </fieldset>}
    </div>
  </main>;
}

export default App;
