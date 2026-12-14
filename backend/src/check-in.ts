import { ApiError, type LiveEvent } from './events.js';
import type { Reservation } from './reservations.js';
import type { Store } from './store.js';

export function checkInOpen(event: LiveEvent, now: number) {
  const dayInJapan = (ms: number) => Math.floor((ms + 9 * 60 * 60 * 1000) / 86_400_000);
  return event.publicationState === 'published' && dayInJapan(Date.parse(event.eventAt)) === dayInJapan(now);
}

export async function recordCheckIn(
  store: Store, event: LiveEvent, actor: string, operator: boolean, input: Record<string, unknown>, clock: () => number,
) {
  const { reservationId, count, expectedCount } = input;
  if (typeof reservationId !== 'string' || !reservationId || typeof count !== 'number'
    || !Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(expectedCount)) {
    throw new ApiError(400, 'INVALID_INPUT', 'Invalid check-in request');
  }
  const entry = operator
    ? await store.findEventReservation(event.eventId, reservationId)
    : { value: await store.getActiveReservation(event.eventId, actor), participantId: actor };
  const before = entry?.value;
  if (!before || before.reservationId !== reservationId || before.state !== 'active' || !entry?.participantId) {
    throw new ApiError(404, 'NO_ACTIVE_RESERVATION', 'Active reservation not found');
  }
  const at = clock();
  if (!checkInOpen(event, at)) throw new ApiError(409, 'CHECK_IN_CLOSED', 'Check-in is closed');

  // Two people in one group may arrive at different desks with the same displayed total.
  const previous = before.checkIn?.count ?? 0;
  if (previous !== expectedCount || count > before.quantity) {
    throw new ApiError(409, 'CONCURRENT_UPDATE', 'Check the current reservation count');
  }
  if (count === previous) return before;
  if (!operator && count < previous) throw new ApiError(403, 'FORBIDDEN', 'Only staff can undo a check-in');

  const after: Reservation = { ...before };
  if (count === 0) delete after.checkIn;
  else after.checkIn = { count, at, method: operator ? 'operator' : 'self' };
  if (!await store.recordCheckIn({
    event, before, after, participantId: entry.participantId, operator: operator ? actor : undefined,
  })) throw new ApiError(409, 'CONCURRENT_UPDATE', 'The reservation changed during check-in');
  return after;
}
