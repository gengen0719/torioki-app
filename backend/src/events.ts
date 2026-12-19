export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type EventInput = ReturnType<typeof eventInput>;
// Events stored before ticket pricing was introduced may lack a price.
export type LiveEvent = Omit<EventInput, 'price'> & {
  price?: number;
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

export function eventInput(body: Record<string, unknown>, bandId?: string) {
  const eventAt = requiredText(body.eventAt);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(eventAt)
    || !Number.isFinite(Date.parse(eventAt))) {
    throw new ApiError(400, 'INVALID_INPUT', 'The event time must include its time zone');
  }
  const reservationDeadlineDate = requiredText(body.reservationDeadlineDate);
  deadlineAt(reservationDeadlineDate);
  const price = body.price;
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0) {
    throw new ApiError(400, 'INVALID_PRICE', 'The price must be a non-negative integer in yen');
  }
  const { imageUrl } = body;
  if (imageUrl !== undefined) {
    const match = typeof imageUrl === 'string' && /^\/event-images\/([\w-]+)\/[\w-]+\.(?:jpe?g|png|webp)$/.exec(imageUrl);
    if (!match || match[0] !== imageUrl || (bandId !== undefined && match[1] !== bandId)) {
      throw new ApiError(400, 'INVALID_IMAGE', 'An event image URL for this band is required');
    }
  }
  return {
    title: requiredText(body.title),
    venue: requiredText(body.venue),
    eventAt,
    reservationDeadlineDate,
    capacity: positiveInteger(body.capacity),
    price,
    ...(typeof imageUrl === 'string' ? { imageUrl } : {}),
  };
}

export function applyEventPatch(event: LiveEvent, patch: Record<string, unknown>): LiveEvent {
  const { imageUrl, ...fields } = event;
  const next = eventInput({
    ...fields, price: event.price ?? 0, ...patch,
    imageUrl: patch.imageUrl === null ? undefined : patch.imageUrl ?? imageUrl,
  }, event.bandId);
  if (event.publicationState === 'published' && next.reservationDeadlineDate !== event.reservationDeadlineDate) {
    throw new ApiError(409, 'DEADLINE_LOCKED', 'The published deadline is fixed');
  }
  if (next.capacity < event.booked) {
    throw new ApiError(409, 'CAPACITY_BELOW_ACTIVE', 'The capacity is below the number of active reservations');
  }
  return { ...fields, ...next, revision: event.revision + 1 };
}

export function publicFields(event: LiveEvent) {
  const { booked, revision, price = 0, imageUrl, ...fields } = event;
  return { ...fields, price, ...(imageUrl === undefined ? {} : { imageUrl }) };
}

export function eventView(event: LiveEvent, hasActiveReservation: boolean, now: number) {
  const remainingQuantity = event.capacity - event.booked;
  const unavailableReason = now >= deadlineAt(event.reservationDeadlineDate) ? 'DEADLINE_PASSED'
    : hasActiveReservation ? 'DUPLICATE_RESERVATION'
      : remainingQuantity === 0 ? 'CAPACITY_EXCEEDED' : null;

  return { ...publicFields(event), remainingQuantity, hasActiveReservation, unavailableReason, canReserve: unavailableReason === null };
}
