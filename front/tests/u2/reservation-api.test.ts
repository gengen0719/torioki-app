import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reservationApi } from '../../src/reservation-api';

afterEach(() => vi.unstubAllGlobals());

describe('予約画面とAPIの契約', () => {
  it('LINEのIDトークンからアプリセッションを取得する', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ token: 'session' }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetch);
    const api = reservationApi('https://api.test');
    await api.authenticate('line-token');
    await api.request('/me/follows');
    const body = '{"idToken":"line-token"}';
    expect(fetch.mock.calls[0][1]).toMatchObject({
      body,
      headers: { 'x-amz-content-sha256': createHash('sha256').update(body).digest('hex') },
    });
    expect(fetch.mock.calls[1][1]).toMatchObject({ headers: { Authorization: 'Bearer session' } });
  });

  it('解除の204を処理する', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(reservationApi('https://api.test').request('/me/follows/band', 'DELETE'))
      .resolves.toEqual({ data: undefined, next: null });
  });

  it('公演一覧の継続カーソルを取得する', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([], { headers: { 'x-next-cursor': 'more' } })));
    await expect(reservationApi('https://api.test').request('/events')).resolves.toEqual({ data: [], next: 'more' });
  });

  it('招待の失効は日本語で案内する', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 'INVITATION_UNAVAILABLE' }, { status: 409 })));
    await expect(reservationApi('https://api.test').request('/invitations/i/accept', 'POST', { token: 'token' }))
      .rejects.toThrow('招待は期限切れ、使用済み、または無効です。');
  });

  it('内部エラーの詳細を画面へ渡さない', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'internal details' }, { status: 500 })));
    await expect(reservationApi('https://api.test').request('/events')).rejects.toThrow('一覧を更新');
  });
});
