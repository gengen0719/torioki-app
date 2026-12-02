export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type EventInput = ReturnType<typeof eventInput>;
export type LiveEvent = EventInput & {
  eventId: string;
  bandId: string;
  revision: number;
  booked: number;
  publicationState: 'draft' | 'published';
};

export function requiredText(value: unknown, max = 150): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new ApiError(400, 'INVALID_INPUT', 'A text field is invalid');
  }
  return value.trim();
}

export function positiveInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, 'INVALID_INPUT', 'A positive integer is required');
  }
  return value;
}

export function deadlineAt(date: string): number {
  const midnight = Date.parse(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(midnight)
    || new Date(midnight).toISOString().slice(0, 10) !== date) {
    throw new ApiError(400, 'INVALID_INPUT', 'The reservation deadline must be a valid calendar date');
  }
  return midnight + 15 * 60 * 60 * 1000;
}

export function eventInput(body: Record<string, unknown>) {
  const eventAt = requiredText(body.eventAt);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(eventAt)
    || !Number.isFinite(Date.parse(eventAt))) {
    throw new ApiError(400, 'INVALID_INPUT', 'The event time must include its time zone');
  }
  const reservationDeadlineDate = requiredText(body.reservationDeadlineDate);
  deadlineAt(reservationDeadlineDate);
  return {
    title: requiredText(body.title),
    venue: requiredText(body.venue),
    eventAt,
    reservationDeadlineDate,
    capacity: positiveInteger(body.capacity),
  };
}

export function applyEventPatch(event: LiveEvent, patch: Record<string, unknown>): LiveEvent {
  const next = eventInput({ ...event, ...patch });
  if (event.publicationState === 'published' && next.reservationDeadlineDate !== event.reservationDeadlineDate) {
    throw new ApiError(409, 'DEADLINE_LOCKED', 'The published deadline is fixed');
  }
  if (next.capacity < event.booked) {
    throw new ApiError(409, 'CAPACITY_BELOW_ACTIVE', 'The capacity is below the number of active reservations');
  }
  return { ...event, ...next, revision: event.revision + 1 };
}

export function publicFields(event: LiveEvent) {
  const { booked, revision, ...fields } = event;
  return fields;
}

export function eventView(event: LiveEvent, hasActiveReservation: boolean, now: number) {
  const remainingQuantity = event.capacity - event.booked;
  const unavailableReason = now >= deadlineAt(event.reservationDeadlineDate) ? 'DEADLINE_PASSED'
    : hasActiveReservation ? 'DUPLICATE_RESERVATION'
      : remainingQuantity === 0 ? 'CAPACITY_EXCEEDED' : null;

  return { ...publicFields(event), remainingQuantity, hasActiveReservation, unavailableReason, canReserve: unavailableReason === null };
}
