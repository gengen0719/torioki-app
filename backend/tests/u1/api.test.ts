import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../../src/api.js';
import { createSessionService } from '../../src/auth.js';
import type { Store } from '../../src/store.js';

const session = createSessionService(Buffer.alloc(32, 1).toString('base64url'));
const { token, participantId } = session.issue('line', 1);
const resolveParticipant = vi.fn();
const getEvent = vi.fn();
const listMyReservations = vi.fn();
const getBandMembership = vi.fn(async () => false);
const api = createApi({
  store: { getEvent, getBandMembership, listMyReservations, resolveParticipant } as unknown as Store,
  sessions: session,
  verifyLine: async () => 'line',
  now: () => 2,
  log: vi.fn(),
});

describe('the screen API boundary', () => {
  it('rejects unauthenticated access to private routes', async () => {
    expect(await api({ method: 'GET', path: '/api/v1/bands' })).toMatchObject({ statusCode: 401 });
  });
  it('exchanges LINE identity for a bearer session', async () => {
    const result = await api({ method: 'POST', path: '/api/v1/session', body: JSON.stringify({ idToken: 'id' }) });
    expect(result.statusCode).toBe(200);
    expect(session.read(JSON.parse(result.body).token, 2)).toBeDefined();
    expect(resolveParticipant).toHaveBeenCalledWith(participantId, 'line');
    expect(JSON.parse(result.body)).not.toHaveProperty('lineUserId');
  });
  it('rejects an operator outside the requested band', async () => {
    expect(await api({ method: 'GET', path: '/api/v1/bands/b/events/e/reservations', authorization: 'Bearer ' + token }))
      .toMatchObject({ statusCode: 403 });
    expect(getEvent).not.toHaveBeenCalled();
  });
  it('returns 404 for an unpublished event', async () => {
    getEvent.mockResolvedValue({ publicationState: 'draft' });
    expect(await api({ method: 'GET', path: '/api/v1/events/e', authorization: 'Bearer ' + token }))
      .toMatchObject({ statusCode: 404 });
  });
  it('returns a generic 500 on storage failure', async () => {
    getEvent.mockRejectedValue(new Error('private upstream detail'));
    const result = await api({ method: 'GET', path: '/api/v1/events/e', authorization: 'Bearer ' + token });
    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('private upstream detail');
  });
  it('adds the event title and date to reservations and keeps entries with missing events', async () => {
    const active = { reservationId: 'r1', eventId: 'e1', reservationName: 'Guest', quantity: 1, state: 'active' };
    const cancelled = { ...active, reservationId: 'r2', state: 'cancelled' };
    const missing = { ...active, reservationId: 'r3', eventId: 'missing' };
    listMyReservations.mockResolvedValue([active, cancelled, missing]);
    const eventAt = '2027-03-21T09:30:00Z';
    getEvent.mockClear().mockImplementation(async id =>
      id === 'e1' ? { title: '春のライブ', eventAt, booked: 4 } : undefined,
    );

    const result = await api({
      method: 'GET', path: '/api/v1/me/reservations', authorization: 'Bearer ' + token,
    });

    expect(result.statusCode).toBe(200);
    expect(listMyReservations).toHaveBeenCalledWith(participantId);
    expect(getEvent.mock.calls).toEqual([['e1'], ['missing']]);
    expect(JSON.parse(result.body)).toEqual([
      { ...active, eventTitle: '春のライブ', eventAt },
      { ...cancelled, eventTitle: '春のライブ', eventAt },
      { ...missing, eventTitle: null, eventAt: null },
    ]);
  });
});
