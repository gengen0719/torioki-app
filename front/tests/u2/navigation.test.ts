import { describe, expect, it } from 'vitest';
import { launchTarget, reservationEntryUrl, venueEntryUrl } from '../../src/navigation';

describe('予約アプリの共有リンク', () => {
  it('メニューを開く', () => expect(launchTarget(new URL('https://app.test/'))).toEqual({ kind: 'home' }));
  it('共有公演へ戻る', () => expect(launchTarget(new URL('https://app.test/events/event-1'))).toEqual({ kind: 'event', id: 'event-1' }));
  it('LIFFの状態から招待を復元する', () => {
    const url = new URL('https://app.test/');
    url.searchParams.set('liff.state', '/invitations/invite-1#token=secret');
    expect(launchTarget(url)).toEqual({ kind: 'invite', id: 'invite-1', token: 'secret' });
  });
  it('外部の遷移先を使わない', () => {
    const url = new URL('https://app.test/?liff.state=//other.test/events/e');
    expect(launchTarget(url)).toEqual({ kind: 'home' });
  });
  it('招待リンクをLINEで開けるURLにする', () => {
    expect(reservationEntryUrl('https://app.test/invitations/i#token=s', '123-abc'))
      .toBe('https://liff.line.me/123-abc/invitations/i#token=s');
  });
});

describe('当日受付の専用画面', () => {
  it('NFC・QR共通のURLから直接開いても、LIFFのリダイレクトを経ても同じ受付を開く', () => {
    const url = new URL(venueEntryUrl('event-a', 'key_test-1', '123-abc'));
    expect(url.href).toBe('https://liff.line.me/123-abc/events/event-a/check-in?key=key_test-1');
    const direct = new URL(url.pathname.slice('/123-abc'.length) + url.search, 'https://app.test');
    const redirect = new URL('https://app.test/');
    redirect.searchParams.set('liff.state', direct.pathname + direct.search);
    const expected = { kind: 'check-in', id: 'event-a', token: 'key_test-1' };
    expect(launchTarget(direct)).toEqual(expected);
    expect(launchTarget(redirect)).toEqual(expected);
  });
  it('管理者用の受付と公演管理を区別し、選択したバンドと公演を保つ', () => {
    for (const kind of ['reception', 'manage']) {
      expect(launchTarget(new URL('https://app.test/events/e/' + kind + '/b')))
        .toEqual({ kind, id: 'e', bandId: 'b' });
    }
  });
  it('外部サイトを指す受付用のLIFF状態を無視する', () => {
    expect(launchTarget(new URL('https://app.test/?liff.state=//other.test/events/e/check-in?key=x')))
      .toEqual({ kind: 'home' });
  });
});
