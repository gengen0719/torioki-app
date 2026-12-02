import { describe, expect, it } from 'vitest';
import { launchTarget, reservationEntryUrl } from '../../src/navigation';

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
