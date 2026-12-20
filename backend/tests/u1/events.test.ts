import { describe, expect, it } from 'vitest';
import { deadlineAt, eventInput, applyEventPatch, eventView } from '../../src/events.js';

const input = {
  title: 'Live', venue: 'Hall', eventAt: '2027-03-21T03:00:00Z',
  reservationDeadlineDate: '2027-03-20', capacity: 12, price: 2500,
};
const event = { ...input, eventId: 'e1', bandId: 'b1', publicationState: 'published' as const, booked: 2, revision: 1 };

describe('event registration and publication', () => {
  it('accepts the local calendar date and computes the exclusive boundary', () => {
    expect(eventInput(input)).toEqual(input);
    expect(new Date(deadlineAt(input.reservationDeadlineDate)).toISOString()).toBe('2027-03-20T15:00:00.000Z');
  });
  it('rejects impossible dates and non-positive capacity', () => {
    expect(() => eventInput({ ...input, reservationDeadlineDate: '2027-02-29' })).toThrow();
    expect(() => eventInput({ ...input, capacity: 0 })).toThrow();
  });
  it('sets, preserves, and clears the optional image', () => {
    const imageUrl = '/event-images/b1/photo.webp';
    const withImage = applyEventPatch(event, { imageUrl });
    expect(eventInput({ ...input, imageUrl }, 'b1')).toMatchObject({ imageUrl });
    expect(eventView(withImage, false, 0)).toMatchObject({ imageUrl });
    expect(applyEventPatch(withImage, { title: 'Updated live', imageUrl: undefined })).toMatchObject({ imageUrl });
    expect(applyEventPatch(withImage, { imageUrl: null })).not.toHaveProperty('imageUrl');
    expect(eventView({ ...event, imageUrl: undefined }, false, 0)).not.toHaveProperty('imageUrl');
  });
  it.each(['', 5, 'https://example.com/photo.png', '/event-images/b2/photo.png', '/event-images/b1/photo.png\n',
    '/event-images/b1/../photo.png', '/event-images/b1/photo.png?x=1'])('rejects invalid image URL %j', imageUrl => {
    expect(() => eventInput({ ...input, imageUrl }, 'b1')).toThrow(expect.objectContaining({ code: 'INVALID_IMAGE' }));
    expect(() => applyEventPatch(event, { imageUrl })).toThrow(expect.objectContaining({ code: 'INVALID_IMAGE' }));
  });
  it('exposes the price after creation and allows setting it on an existing published event', () => {
    const draft = eventInput({ ...input, price: 2500 });
    expect(eventView({ ...event, ...draft }, false, 0).price).toBe(2500);
    const legacy = { ...event, price: undefined };
    expect(eventView(legacy, false, 0).price).toBe(0);
    expect(applyEventPatch(legacy, { title: 'Updated live' }).price).toBe(0);

    const free = applyEventPatch(legacy, { price: 0 });
    expect(eventView(free, false, 0).price).toBe(0);
    expect(applyEventPatch(free, { title: 'Updated live' }).price).toBe(0);
  });
  it.each([undefined, '', -1, 1.5, '2000', null, Number.MAX_SAFE_INTEGER + 1])('rejects invalid ticket price %s', price => {
    expect(() => eventInput({ ...input, price })).toThrow(expect.objectContaining({ code: 'INVALID_PRICE' }));
    expect(() => applyEventPatch(event, { price })).toThrow(expect.objectContaining({ code: 'INVALID_PRICE' }));
  });
  it('keeps the cutoff fixed after publication', () => {
    expect(() => applyEventPatch(event, { reservationDeadlineDate: '2027-03-19' })).toThrow(expect.objectContaining({ code: 'DEADLINE_LOCKED' }));
  });
  it('allows the cutoff to change before publication', () => {
    expect(applyEventPatch({ ...event, publicationState: 'draft' }, { reservationDeadlineDate: '2027-03-19' }).reservationDeadlineDate).toBe('2027-03-19');
  });
  it('allows the last instant before cutoff and closes at the boundary', () => {
    const cutoff = deadlineAt(input.reservationDeadlineDate);
    expect(eventView(event, false, cutoff - 1).canReserve).toBe(true);
    expect(eventView(event, false, cutoff)).toMatchObject({ canReserve: false, unavailableReason: 'DEADLINE_PASSED' });
  });
  it('reports a sold-out event and the signed-in participant’s existing reservation', () => {
    const before = deadlineAt(input.reservationDeadlineDate) - 1;
    expect(eventView({ ...event, booked: 12 }, false, before)).toMatchObject({ remainingQuantity: 0, unavailableReason: 'CAPACITY_EXCEEDED' });
    expect(eventView(event, true, before)).toMatchObject({ hasActiveReservation: true, unavailableReason: 'DUPLICATE_RESERVATION' });
  });
  it('rejects capacity reductions below committed reservations', () => {
    expect(() => applyEventPatch(event, { capacity: 1 })).toThrow(expect.objectContaining({ code: 'CAPACITY_BELOW_ACTIVE' }));
    expect(applyEventPatch(event, { capacity: 2 }).capacity).toBe(2);
  });
});
