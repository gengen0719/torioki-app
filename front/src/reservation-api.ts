export interface Band { bandId: string; displayName: string }
export interface LiveEvent {
  eventId: string;
  bandId: string;
  title: string;
  venue: string;
  eventAt: string;
  reservationDeadlineDate: string;
  publicationState: string;
  shareUrl?: string;
  canReserve?: boolean;
  unavailableReason?: string | null;
  remainingQuantity?: number;
}
export interface Reservation {
  reservationId: string;
  eventId: string;
  reservationName: string;
  quantity: number;
  state: 'active' | 'cancelled';
}

export const errors: Record<string, string> = {
  CAPACITY_EXCEEDED: '残り枚数が足りません。',
  DEADLINE_PASSED: '受付は終了しました。',
  DUPLICATE_RESERVATION: '申し込み済みです。',
  ALREADY_RESERVED: '申し込み済みです。',
  INVITATION_UNAVAILABLE: '招待は期限切れ、使用済み、または無効です。',
  FORBIDDEN: 'この操作を行う権限がありません。',
  NOT_FOUND: '対象が見つかりません。',
};

export function reservationApi(origin: string) {
  let token: string | undefined;
  async function request<T>(path: string, method = 'GET', body?: unknown) {
    const response = await fetch(new URL('/api/v1' + path, origin), {
      method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(errors[error?.code] ?? '操作を確認できませんでした。一覧を更新して結果をご確認ください。');
    }
    const data = response.status === 204 ? undefined as T : await response.json() as T;
    return { data, next: response.headers.get('x-next-cursor') };
  }
  return {
    request,
    async authenticate(idToken: string) {
      token = (await request<{ token: string }>('/session', 'POST', { idToken })).data.token;
    },
  };
}
