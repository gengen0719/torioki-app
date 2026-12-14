import { ApiError, deadlineAt, positiveInteger } from './events.js';
import type { Store } from './store.js';

type Change = { actor: string; reservationId: string } & (
  { kind: 'self-cancel' }
  | { kind: 'operator-cancel'; bandId: string; eventId: string }
  | { kind: 'operator-amend'; bandId: string; eventId: string; patch: Record<string, unknown> }
);

export async function changeReservation(store: Store, action: Change, clock: () => number) {
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'Reservation not found');
  const operator = action.kind !== 'self-cancel';

  let quantity: number | undefined;
  if (action.kind === 'operator-amend') {
    if (Object.keys(action.patch).some(key => key !== 'quantity')) {
      throw new ApiError(400, 'INVALID_INPUT', 'Only the number of tickets can be changed');
    }
    quantity = positiveInteger(action.patch.quantity);
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    if (operator && !await store.getBandMembership(action.actor, action.bandId)) {
      throw new ApiError(403, 'FORBIDDEN', 'Band management access is required');
    }
    const managedEvent = operator ? await store.getEvent(action.eventId) : undefined;
    if (operator && managedEvent?.bandId !== action.bandId) throw notFound();
    const entry = operator
      ? await store.findEventReservation(action.eventId, action.reservationId)
      : { value: await store.getMyReservation(action.actor, action.reservationId), participantId: action.actor };
    if (!entry?.value) throw notFound();
    const before = entry.value;
    if (before.state === 'cancelled') {
      if (quantity === undefined) return before;
      throw new ApiError(409, 'RESERVATION_CANCELLED', 'A cancelled reservation cannot be changed');
    }
    if (before.checkIn) {
      throw new ApiError(409, 'ALREADY_CHECKED_IN', 'A checked-in reservation cannot be changed');
    }
    if (!entry.participantId) throw notFound();
    const current = managedEvent ?? await store.getEvent(before.eventId);
    if (!current) throw notFound();
    const now = clock();
    if (!operator && now >= deadlineAt(current.reservationDeadlineDate)) {
      throw new ApiError(409, 'DEADLINE_PASSED', 'The reservation deadline has passed');
    }
    if (quantity !== undefined && quantity > current.capacity - current.booked + before.quantity) {
      throw new ApiError(409, 'CAPACITY_EXCEEDED', 'Not enough tickets remain');
    }
    const after = quantity === undefined
      ? { ...before, state: 'cancelled' as const }
      : { ...before, quantity };
    if (await store.changeReservation({
      event: current, before, after, participantId: entry.participantId,
      operator: operator ? action.actor : undefined, now,
    })) return after;
  }
  throw new ApiError(409, 'CONCURRENT_UPDATE', 'The reservation changed during the operation');
}
