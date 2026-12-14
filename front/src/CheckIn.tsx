import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { venueEntryUrl } from './navigation';
import type { LiveEvent, Reservation, reservationApi } from './reservation-api';
import './CheckIn.css';

type Props = { api: ReturnType<typeof reservationApi>; eventId: string };
type Info = { event: LiveEvent; open: boolean };
type Roster = Info & { reservations: Reservation[]; token: string };
type Ticket = Info & { reservation: Reservation | null };

const received = (item: Reservation) => item.checkIn?.count ?? 0;
const time = (at: number) => new Date(at).toLocaleTimeString('ja-JP', {
  timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit',
});
const message = (error: unknown) => error instanceof Error ? error.message : '受付状況を確認できませんでした。';

function useCheckIn<T extends Roster | Ticket>(api: Props['api'], path: string, token?: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const saving = useRef(false);

  const refresh = useCallback(async () => {
    if (saving.current) return;
    const id = ++sequence.current;
    try {
      const result = token === undefined ? await api.request<T>(path) : await api.request<T>(path, 'POST', { token });
      if (id !== sequence.current) return;
      setData(result.data);
      setError('');
    } catch (err) {
      if (id === sequence.current) {
        setData(undefined);
        setError(message(err));
      }
    }
  }, [api, path, token]);

  useEffect(() => {
    const initial = window.setTimeout(refresh, 0);
    const interval = token === undefined ? window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000) : undefined;
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, token]);

  async function save(item: Reservation, count: number) {
    if (saving.current) return;
    saving.current = true;
    sequence.current++; // Ignore any older roster response that arrives during a write.
    setBusy(true);
    setSaveError('');
    try {
      const result = await api.request<Reservation>(path, 'PUT', {
        token, reservationId: item.reservationId, expectedCount: received(item), count,
      });
      setData(current => {
        if (!current) return current;
        if ('reservation' in current) return { ...current, reservation: result.data };
        return { ...current, reservations: current.reservations.map(row =>
          row.reservationId === item.reservationId ? result.data : row) };
      });
    } catch (err) {
      saving.current = false;
      await refresh();
      setSaveError(message(err));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return {
    data, busy, save, error: error || saveError,
    refresh: () => { setSaveError(''); void refresh(); },
  };
}

function Heading({ info }: { info: Info }) {
  const { event, open } = info;
  return <header>
    <strong>当日受付</strong>
    <h1>{event.title}</h1>
    <p>{new Date(event.eventAt).toLocaleString('ja-JP', {
      timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short',
    })} · {event.venue}</p>
    {!open && <p className="notice">来場受付は公演当日（日本時間）のみ可能です。</p>}
  </header>;
}

function Status({ error, loading, refresh }: { error: string; loading: boolean; refresh: () => void }) {
  if (error) return <p className="notice" role="alert">{error}{' '}
    <button onClick={loading ? () => location.reload() : refresh}>{loading ? '再読み込み' : '再取得'}</button>
  </p>;
  return loading ? <p role="status">受付状況を確認しています…</p> : null;
}

function VenueCode({ url }: { url: string }) {
  const [status, setStatus] = useState('');
  return <section className="venue-code">
    <h2>来場者用QRコード</h2>
    <p>スマートフォンで読み取り、LINEで受付してください。</p>
    <QRCodeSVG value={url} size={300} level="M" marginSize={4} title="この公演の来場受付" />
    <div className="tag-setup">
      <h3>NFCタグ用URL</h3>
      <p>このURLをタグ書き込みアプリでURLとして記録してください。QRコードと同じ受付画面が開きます。</p>
      <input aria-label="NFCタグ用URL" readOnly value={url} onFocus={e => e.target.select()} />
      <div className="actions">
        <button onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setStatus('URLをコピーしました。');
          } catch {
            setStatus('URLを長押ししてコピーしてください。');
          }
        }}>URLをコピー</button>
        <button className="light" onClick={() => window.print()}>QRコードを印刷</button>
      </div>
      <p role="status">{status}</p>
    </div>
  </section>;
}

export function Reception({ api, eventId, bandId, liffId }: Props & { bandId: string; liffId: string }) {
  const { data, busy, save, refresh, error } = useCheckIn<Roster>(api, '/bands/' + bandId + '/events/' + eventId + '/check-in');
  const [showCode, setShowCode] = useState(false);
  const [query, setQuery] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const rows = data?.reservations ?? [];
  const total = rows.reduce((sum, item) => sum + item.quantity, 0);
  const arrived = rows.reduce((sum, item) => sum + received(item), 0);
  const visible = rows.filter(item =>
    (!pendingOnly || received(item) < item.quantity)
    && item.reservationName.normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase()));
  return <main className="check-in">
    <div className="actions top">
      <a href={'/events/' + eventId + '/manage/' + bandId}>← 公演管理</a>
      {data && <button className="light" onClick={() => setShowCode(!showCode)}>
        {showCode ? '受付一覧に戻る' : 'QRコード・NFC'}
      </button>}
    </div>
    <Status loading={!data} error={error} refresh={refresh} />
    {data && <>
      <Heading info={data} />
      {showCode ? <VenueCode url={venueEntryUrl(eventId, data.token, liffId)} /> : <>
        <section className="summary" aria-label="来場状況">
          <div className="actions">
            <div>受付済み <b>{arrived}</b> / {total} 名</div>
            <div>未受付 <b>{total - arrived}</b> 名</div>
          </div>
          <progress max={total || 1} value={arrived} aria-label="受付済み人数" />
        </section>
        <div className="actions">
          <label><input type="checkbox" checked={pendingOnly} onChange={e => setPendingOnly(e.target.checked)} /> 未受付のある予約</label>
          <button className="light" disabled={busy} onClick={refresh}>一覧を更新</button>
        </div>
        <input type="search" placeholder="取り置き名で検索" aria-label="取り置き名で検索"
          value={query} onChange={e => setQuery(e.target.value)} />
        {!visible.length && <p>{rows.length ? '条件に合う取り置きはありません。' : '有効な取り置きはありません。'}</p>}
        <ul aria-label="取り置き一覧">{visible.map(item => {
          const count = received(item);
          const remaining = item.quantity - count;
          return <li key={item.reservationId}>
            <div>
              <h2>{item.reservationName}</h2>
              <small>受付番号 {item.reservationId.slice(0, 8)}</small>
              <span>{count} / {item.quantity}名 · {remaining === 0 ? '受付済み' : count ? '一部受付' : '未受付'}</span>
              {item.checkIn && <small>最終受付 {time(item.checkIn.at)} · {item.checkIn.method === 'self' ? 'セルフ' : 'スタッフ'}</small>}
            </div>
            {data.open && <div className="actions">
              {count > 0 && <button className="light" disabled={busy} onClick={() => {
                if (confirm(item.reservationName + 'さんの受付を1名分戻しますか？')) void save(item, count - 1);
              }}>1名戻す</button>}
              {remaining > 0 && <button disabled={busy} onClick={() => save(item, count + 1)}>1名受付</button>}
            </div>}
          </li>;
        })}</ul>
      </>}
    </>}
  </main>;
}

export function SelfCheckIn({ api, eventId, token }: Props & { token: string }) {
  const { data, busy, save, refresh, error } = useCheckIn<Ticket>(api, '/events/' + eventId + '/check-in', token);
  const item = data?.reservation;
  const count = item ? received(item) : 0;
  return <main className="check-in ticket">
    <Status loading={!data} error={error} refresh={refresh} />
    {data && <>
      <Heading info={data} />
      {item ? <section>
        <h2>{item.reservationName} さん</h2>
        <p>受付番号 {item.reservationId.slice(0, 8)} · {item.quantity}枚</p>
        <div role="status">
          {item.checkIn && <p className="receipt">✓ {count === item.quantity ? '受付完了' : '一部受付済み'}<br />
            {count} / {item.quantity}名 · {time(item.checkIn.at)}</p>}
        </div>
        {data.open && count < item.quantity && <>
          <p>来場した方の分だけ受付してください。</p>
          <button disabled={busy} onClick={() => {
            if (item.quantity === 1 || confirm('1名分を受付しますか？')) void save(item, count + 1);
          }}>1名受付する</button>
          {item.quantity - count > 1 && <button className="light" disabled={busy} onClick={() => {
            if (confirm('未受付の' + (item.quantity - count) + '名全員を受付しますか？')) void save(item, item.quantity);
          }}>未受付の{item.quantity - count}名をまとめて受付</button>}
        </>}
        {count > 0 && <p>この画面を受付スタッフにお見せください。</p>}
      </section> : <p className="notice">このLINEアカウントには有効な取り置きがありません。受付スタッフにお声がけください。</p>}
    </>}
    <a href="/">とりおきのホームへ</a>
  </main>;
}
