import { describe, expect, it, vi } from 'vitest';
import { reserve, type ReservationStore } from '../../src/reservations.js';
import { deadlineAt, type LiveEvent } from '../../src/events.js';

const event: LiveEvent = {
  eventId: 'e', bandId: 'b', title: 'Show', venue: 'Hall',
  eventAt: '2027-03-21T03:00:00Z', reservationDeadlineDate: '2027-03-20',
  booked: 0, capacity: 1, revision: 1, publicationState: 'published',
};
const before = deadlineAt(event.reservationDeadlineDate) - 1;
const input = { reservationName: 'Guest', quantity: 1 };

function setup(initial = event) {
  let current = initial;
  const reservations = new Set<string>();
  const store: ReservationStore = {
    getEvent: async () => ({ ...current }),
    hasReservation: async (_, id) => reservations.has(id),
    commitReservation: async (expected, participantId, reservation) => {
      if (current.revision !== expected.revision || reservations.has(participantId)) return false;
      reservations.add(participantId);
      current = { ...current, booked: current.booked + reservation.quantity, revision: current.revision + 1 };
      return true;
    },
  };
  return { store, current: () => current };
}

describe('booking the final ticket', () => {
  it('commits only one of two requests competing for the final ticket', async () => {
    const { store, current } = setup();
    const results = await Promise.allSettled(['a', 'b'].map(id => reserve(store, id, 'e', input, () => before)));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(current().booked).toBe(1);
  });
  it('leaves the first booking in place when a response is lost and the participant retries', async () => {
    const { store, current } = setup();
    await reserve(store, 'a', 'e', input, () => before);
    await expect(reserve(store, 'a', 'e', input, () => before)).rejects.toMatchObject({ code: 'DUPLICATE_RESERVATION' });
    expect(current().booked).toBe(1);
  });
  it('rejects a request that crosses the cutoff after reading event details', async () => {
    const { store, current } = setup();
    await expect(reserve(store, 'a', 'e', input, () => before + 1)).rejects.toMatchObject({ code: 'DEADLINE_PASSED' });
    expect(current().booked).toBe(0);
  });
  it('does not disclose an unpublished event', async () => {
    const { store } = setup({ ...event, publicationState: 'draft' });
    await expect(reserve(store, 'a', 'e', input, () => before)).rejects.toMatchObject({ status: 404 });
  });
  it('rechecks capacity if a concurrent update wins', async () => {
    const { store } = setup({ ...event, capacity: 2 });
    vi.spyOn(store, 'getEvent').mockResolvedValueOnce({ ...event, capacity: 2 })
      .mockResolvedValue({ ...event, booked: 1, revision: 2 });
    vi.spyOn(store, 'commitReservation').mockResolvedValue(false);
    await expect(reserve(store, 'a', 'e', input, () => before)).rejects.toMatchObject({ code: 'CAPACITY_EXCEEDED' });
  });
});
