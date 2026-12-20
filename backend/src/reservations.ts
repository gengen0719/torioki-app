import { randomUUID } from 'node:crypto';
import { ApiError, deadlineAt, positiveInteger, requiredText, type LiveEvent } from './events.js';

export type Reservation = {
  reservationId: string;
  eventId: string;
  reservationName: string;
  quantity: number;
  state: 'active' | 'cancelled';
  checkIn?: { count: number; at: number; method: 'operator' | 'self' };
};

export interface ReservationStore {
  getEvent(eventId: string): Promise<LiveEvent | undefined>;
  hasReservation(eventId: string, participantId: string): Promise<boolean>;
  commitReservation(event: LiveEvent, participantId: string, value: Reservation, now: number): Promise<boolean>;
}

export async function reserve(
  store: ReservationStore, participantId: string, eventId: string, input: Record<string, unknown>, clock: () => number,
): Promise<Reservation> {
  const value: Reservation = {
    eventId, reservationId: randomUUID(), state: 'active',
    reservationName: requiredText(input.reservationName), quantity: positiveInteger(input.quantity),
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const event = await store.getEvent(eventId);
    if (!event || event.publicationState !== 'published') {
      throw new ApiError(404, 'NOT_FOUND', 'Event not found');
    }
    const duplicate = await store.hasReservation(eventId, participantId);
    const now = clock();
    if (now >= deadlineAt(event.reservationDeadlineDate)) {
      throw new ApiError(409, 'DEADLINE_PASSED', 'The reservation deadline has passed');
    }
    if (duplicate) throw new ApiError(409, 'DUPLICATE_RESERVATION', 'An active reservation already exists');
    if (value.quantity > event.capacity - event.booked) {
      throw new ApiError(409, 'CAPACITY_EXCEEDED', 'Not enough tickets remain');
    }
    if (await store.commitReservation(event, participantId, value, now)) return value;
  }
  throw new ApiError(409, 'CONCURRENT_UPDATE', 'The event changed while the reservation was being made');
}
