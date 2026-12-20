import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ApiError, type LiveEvent } from './events.js';

type EventKey = [number, string];

function key(event: LiveEvent): EventKey {
  return [Date.parse(event.eventAt), event.eventId];
}

function compare(left: EventKey, right: EventKey) {
  return left[0] - right[0] || (left[1] < right[1] ? -1 : left[1] === right[1] ? 0 : 1);
}

function decodeCursor(value: string): EventKey {
  try {
    if (!/^[A-Za-z0-9_-]{1,240}$/.test(value)) throw new Error();
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (Array.isArray(decoded) && decoded.length === 2 && Number.isSafeInteger(decoded[0])
      && typeof decoded[1] === 'string' && /^[\w-]+$/.test(decoded[1])) return [decoded[0], decoded[1]];
  } catch {
    // Both encoding and shape errors have the same public response.
  }
  throw new ApiError(400, 'INVALID_CURSOR', 'The event cursor is invalid');
}

export function eventPage(items: LiveEvent[], limit = '20', cursor?: string) {
  if (!/^[1-9][0-9]?$|^100$/.test(limit)) {
    throw new ApiError(400, 'INVALID_LIMIT', 'The event page size must be 1 to 100');
  }
  const after = cursor === undefined ? undefined : decodeCursor(cursor);
  const events = items.filter(event => event.publicationState === 'published'
    && (!after || compare(key(event), after) > 0)).sort((left, right) => compare(key(left), key(right)));
  const page = events.slice(0, Number(limit));
  return {
    events: page,
    cursor: events.length > page.length ? Buffer.from(JSON.stringify(key(page[page.length - 1]))).toString('base64url') : undefined,
  };
}

export type Invitation = {
  invitationId: string;
  bandId: string;
  tokenDigest: string;
  expiresAt: number;
  state: 'open' | 'accepted' | 'revoked';
};

export function invitationDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function issueInvitation(bandId: string, now: number) {
  const token = randomBytes(32).toString('base64url');
  const invitation: Invitation = {
    bandId, invitationId: randomUUID(), tokenDigest: invitationDigest(token),
    expiresAt: now + 86_400_000, state: 'open',
  };
  return { invitation, token };
}
