import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../../src/api.js';
import { createSessionService } from '../../src/auth.js';
import { createImageStore } from '../../src/images.js';
import type { S3Client } from '@aws-sdk/client-s3';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import type { LiveEvent } from '../../src/events.js';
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

describe('event images', () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const imagePath = '/api/v1/bands/b/event-images';
  const eventsPath = '/api/v1/bands/b/events';
  const oldImage = '/event-images/b/old.png';
  const newImage = '/event-images/b/new.webp';
  const eventInput = {
    title: 'Live', venue: 'Hall', eventAt: '2027-03-21T03:00:00Z',
    reservationDeadlineDate: '2027-03-20', capacity: 12, price: 2500,
  };
  function setup(member = true, configured = true) {
    let event: LiveEvent;
    const send = vi.fn(async () => ({}));
    const log = vi.fn();
    const updateEvent = vi.fn(async (_: string, value: LiveEvent) => { event = value; return true; });
    const api = createApi({
      store: {
        getBandMembership: async () => member,
        createEvent: async (_: string, value: LiveEvent) => { event = value; return true; },
        updateEvent,
        getEvent: async () => event,
        listEvents: async () => [event],
        listFollows: async () => [{ bandId: 'b' }],
        hasReservation: async () => false,
      } as unknown as Store,
      imageStore: configured ? createImageStore({ send } as unknown as S3Client, 'web', 'event-images/') : undefined,
      sessions: session, verifyLine: async () => 'line', now: () => 2, log,
    });
    return {
      send,
      log,
      updateEvent,
      setEvent: (value: LiveEvent) => { event = value; },
      request: async (method: string, path: string, payload?: unknown, authorized = true) =>
        api({ method, path, authorization: authorized ? 'Bearer ' + token : undefined, body: JSON.stringify(payload) }),
    };
  }

  it('uploads an image and displays its URL on the created, published and listed event until cleared', async () => {
    const { request, send } = setup();
    const uploaded = await request('POST', imagePath, { contentType: 'image/png', data: png.toString('base64') });
    expect(uploaded.statusCode).toBe(201);
    const { imageUrl } = JSON.parse(uploaded.body);
    expect(imageUrl).toMatch(/^\/event-images\/b\/[a-f0-9-]{36}\.png$/);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ input: {
      Bucket: 'web', Key: imageUrl.slice(1), Body: png, ContentType: 'image/png',
      CacheControl: 'public, max-age=31536000, immutable',
    } }));

    const created = await request('POST', eventsPath, {
      title: 'Live', venue: 'Hall', eventAt: '2027-03-21T03:00:00Z',
      reservationDeadlineDate: '2027-03-20', capacity: 12, price: 2500, imageUrl,
    });
    expect(created.statusCode).toBe(201);
    const { eventId } = JSON.parse(created.body);
    expect(JSON.parse(created.body)).toMatchObject({ imageUrl });
    const detail = eventsPath + '/' + eventId;
    expect((await request('POST', detail + '/publish')).statusCode).toBe(200);
    expect(JSON.parse((await request('GET', eventsPath)).body)).toMatchObject([{ imageUrl }]);
    expect(JSON.parse((await request('GET', '/api/v1/events')).body)).toMatchObject([{ imageUrl }]);
    expect(JSON.parse((await request('GET', '/api/v1/events/' + eventId)).body)).toMatchObject({ imageUrl });
    expect(JSON.parse((await request('PATCH', detail, { imageUrl: null })).body)).not.toHaveProperty('imageUrl');
    expect(JSON.parse((await request('GET', '/api/v1/events/' + eventId)).body)).not.toHaveProperty('imageUrl');
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(expect.any(DeleteObjectCommand));
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ input: { Bucket: 'web', Key: imageUrl.slice(1) } }));
  });

  it('deletes only the previous image after the replacement is saved', async () => {
    const { request, send, updateEvent } = setup();
    const created = await request('POST', eventsPath, { ...eventInput, imageUrl: oldImage });
    const detail = eventsPath + '/' + JSON.parse(created.body).eventId;

    await request('PATCH', detail, { price: 3000 });
    await request('PATCH', detail, { imageUrl: oldImage });
    expect(send).not.toHaveBeenCalled();

    const updated = await request('PATCH', detail, { imageUrl: newImage });
    expect(updated.statusCode).toBe(200);
    expect(JSON.parse(updated.body)).toMatchObject({ imageUrl: newImage });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeleteObjectCommand));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ input: { Bucket: 'web', Key: oldImage.slice(1) } }));
    expect(updateEvent.mock.invocationCallOrder.at(-1)).toBeLessThan(send.mock.invocationCallOrder[0]);
  });

  it('does not delete the previous image when the event update fails', async () => {
    const { request, send, updateEvent } = setup();
    const created = await request('POST', eventsPath, { ...eventInput, imageUrl: oldImage });
    updateEvent.mockResolvedValue(false);
    const result = await request('PATCH', eventsPath + '/' + JSON.parse(created.body).eventId, { imageUrl: newImage });
    expect(result.statusCode).toBe(409);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the event update successful and logs an image deletion failure', async () => {
    const { request, send, log } = setup();
    const created = await request('POST', eventsPath, { ...eventInput, imageUrl: oldImage });
    send.mockRejectedValueOnce(new Error('bucket detail'));
    const updated = await request('PATCH', eventsPath + '/' + JSON.parse(created.body).eventId, { imageUrl: newImage });
    expect(updated.statusCode).toBe(200);
    expect(JSON.parse(updated.body)).toMatchObject({ imageUrl: newImage });
    expect(log).toHaveBeenCalledExactlyOnceWith({
      requestId: expect.any(String), operation: 'event-image-delete', outcome: 'IMAGE_DELETE_FAILED',
      timestamp: new Date(2).toISOString(),
    });
  });

  it.each([
    '/assets/old.png',
    '/event-images/b-other/old.png',
    '/event-images/b/../b-other/old.png',
    '/event-images/b/%2e%2e%2fold.png',
    '/event-images/b/old.png\n',
  ])('does not delete an invalid stored URL (%j)', async imageUrl => {
    const { request, send, setEvent } = setup();
    setEvent({ ...eventInput, eventId: 'e', bandId: 'b', imageUrl, revision: 1, booked: 0, publicationState: 'draft' });
    expect((await request('PATCH', eventsPath + '/e', { imageUrl: newImage })).statusCode).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects missing sessions, nonmembers, unconfigured storage and storage errors', async () => {
    const payload = { contentType: 'image/png', data: png.toString('base64') };
    const { request, send } = setup();
    expect((await request('POST', imagePath, payload, false)).statusCode).toBe(401);
    expect((await setup(false).request('POST', imagePath, payload)).statusCode).toBe(403);
    expect((await setup(true, false).request('POST', imagePath, payload)).statusCode).toBe(503);
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error('bucket detail'));
    const failed = await request('POST', imagePath, payload);
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain('bucket detail');
  });

  it.each([
    ['image/svg+xml', () => png.toString('base64')],
    ['image/png', () => ''],
    ['image/png', () => png.toString('base64') + '!'],
    ['image/jpeg', () => png.toString('base64')],
    ['image/webp', () => Buffer.from('RIFF0000WAVE').toString('base64')],
    ['image/png', () => Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024 - png.length + 1)]).toString('base64')],
  ])('rejects invalid %s upload data', async (contentType, data) => {
    const { request, send } = setup();
    const result = await request('POST', imagePath, { contentType, data: data() });
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body)).toMatchObject({ code: 'INVALID_IMAGE' });
    expect(send).not.toHaveBeenCalled();
  });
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
