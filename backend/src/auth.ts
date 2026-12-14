import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function createSessionService(encodedKey: string) {
  const key = Buffer.from(encodedKey, 'base64url');
  if (key.length < 32) throw new Error('Session key must contain at least 32 bytes');
  const sign = (payload: string) => createHmac('sha256', key).update('session:' + payload).digest('base64url');

  // Separate the venue link from both public event IDs and login credentials.
  const checkInToken = (eventId: string) => createHmac('sha256', key).update('check-in:' + eventId).digest('base64url');

  return {
    checkInToken,
    validCheckInToken(eventId: string, token: unknown) {
      return typeof token === 'string' && /^[\w-]{43}$/.test(token)
        && timingSafeEqual(Buffer.from(token), Buffer.from(checkInToken(eventId)));
    },
    issue(subject: string, now: number) {
      const participantId = createHash('sha256').update('line-participant:' + subject).digest('hex');
      const expiresAt = now + 60 * 60 * 1000;
      const payload = participantId + '.' + expiresAt;
      return { participantId, expiresAt, token: payload + '.' + sign(payload) };
    },
    read(token: string, now: number) {
      const parts = /^([a-f0-9]{64})\.(\d{1,16})\.([A-Za-z0-9_-]{43})$/.exec(token);
      if (!parts || Number(parts[2]) <= now) return undefined;
      const expected = Buffer.from(sign(parts[1] + '.' + parts[2]));
      return timingSafeEqual(Buffer.from(parts[3]), expected) ? parts[1] : undefined;
    },
  };
}

export function createLineVerifier(channelId: string, request: typeof fetch = fetch) {
  return async (token: string, now: number): Promise<string | undefined> => {
    const response = await request('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      body: new URLSearchParams({ id_token: token, client_id: channelId }),
      signal: AbortSignal.timeout(4000),
    });
    if (response.status === 400 || response.status === 401) return undefined;
    if (!response.ok) throw new Error('LINE verification unavailable');
    const claims = await response.json();
    if (claims?.iss !== 'https://access.line.me' || claims.aud !== channelId
      || typeof claims.sub !== 'string' || !claims.sub
      || typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return undefined;
    return claims.sub;
  };
}
