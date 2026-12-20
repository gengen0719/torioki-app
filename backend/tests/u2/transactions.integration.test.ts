import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../src/api.js';
import { createSessionService } from '../../src/auth.js';
import { createDynamoStore } from '../../src/store.js';

describe.skipIf(!process.env.DYNAMODB_LOCAL_ENDPOINT)('U2 behavior through DynamoDB', () => {
  const client = new DynamoDBClient({
    endpoint: process.env.DYNAMODB_LOCAL_ENDPOINT, region: 'ap-northeast-1', maxAttempts: 1,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  const table = 'torioki-u2-' + randomUUID();
  const store = createDynamoStore(DynamoDBDocumentClient.from(client), table);
  const sessions = createSessionService(Buffer.alloc(32, 1).toString('base64url'));
  const baseline = Date.parse('2027-03-20T12:00:00Z');
  const cutoff = Date.parse('2027-03-20T15:00:00Z');
  let clock = baseline;
  const logs: unknown[] = [];
  const api = createApi({
    store, sessions, verifyLine: async id => id, shareOrigin: 'https://staging.example.test',
    now: () => clock, log: entry => logs.push(entry),
  });

  beforeAll(async () => {
    await client.send(new CreateTableCommand({
      TableName: table, BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
    }));
  });
  afterAll(async () => {
    await client.send(new DeleteTableCommand({ TableName: table }));
    client.destroy();
  });

  function guest() {
    const id = randomUUID();
    return () => sessions.issue(id, clock).token;
  }
  async function call(user: ReturnType<typeof guest>, method: string, resource: string, body?: unknown) {
    const [path, query] = resource.split('?');
    const result = await api({
      method, path: '/api/v1' + path, query, authorization: 'Bearer ' + user(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ...result, data: result.body ? JSON.parse(result.body) : undefined };
  }
  async function fixture() {
    clock = baseline;
    const operator = guest();
    const participant = guest();
    const { data: band } = await call(operator, 'POST', '/bands', { displayName: 'Band' });
    const bandEvents = '/bands/' + band.bandId + '/events';
    const input = {
      title: 'Live', venue: 'Hall', eventAt: '2027-03-21T03:00:00Z', capacity: 2, price: 1500,
      reservationDeadlineDate: '2027-03-20',
    };
    const { data: event } = await call(operator, 'POST', bandEvents, input);
    const eventPath = '/events/' + event.eventId;
    const managedPath = bandEvents + '/' + event.eventId;
    await call(operator, 'POST', managedPath + '/publish');
    return {
      operator, participant, band, bandEvents, event, eventPath, managedPath, input,
      booking: (user = participant, quantity = 1) => call(user, 'POST', eventPath + '/reservations', { reservationName: 'Guest', quantity }),
    };
  }

  it('follows idempotently, limits listings to followed published events, and keeps direct links after unfollow', async () => {
    const f = await fixture();
    const { data: draft } = await call(f.operator, 'POST', f.bandEvents, f.input);
    const other = await fixture();
    const route = '/me/follows/' + f.band.bandId;
    expect((await call(f.participant, 'GET', '/events')).data).toEqual([]);
    expect((await call(f.participant, 'PUT', route)).statusCode).toBe(204);
    expect((await call(f.participant, 'PUT', route)).statusCode).toBe(204);
    expect((await call(f.participant, 'GET', '/me/follows')).data).toEqual([f.band]);
    const { data: visible } = await call(f.participant, 'GET', '/events');
    expect(visible.map((event: { eventId: string }) => event.eventId)).toEqual([f.event.eventId]);
    expect(visible).not.toContainEqual(draft);
    expect(visible).not.toContainEqual(other.event);
    expect((await call(f.participant, 'DELETE', route)).statusCode).toBe(204);
    expect((await call(f.participant, 'DELETE', route)).statusCode).toBe(204);
    expect((await call(f.participant, 'GET', '/events')).data).toEqual([]);
    expect((await call(f.participant, 'GET', f.eventPath)).statusCode).toBe(200);
  });

  it('returns a cursor header and delivers the second event only once', async () => {
    const f = await fixture();
    await call(f.participant, 'PUT', '/me/follows/' + f.band.bandId);
    const { data } = await call(f.operator, 'POST', f.bandEvents, { ...f.input, eventAt: '2027-03-22T03:00:00Z' });
    await call(f.operator, 'POST', f.bandEvents + '/' + data.eventId + '/publish');
    const first = await call(f.participant, 'GET', '/events?limit=1');
    expect(first.data[0].eventId).toBe(f.event.eventId);
    const next = await call(f.participant, 'GET', '/events?limit=1&cursor=' + first.headers['x-next-cursor']);
    expect(next.data[0].eventId).toBe(data.eventId);
    expect(next.headers['x-next-cursor']).toBeUndefined();
  });

  async function invitation() {
    const f = await fixture();
    const route = '/bands/' + f.band.bandId + '/invitations';
    const result = await call(f.operator, 'POST', route);
    expect(result.statusCode).toBe(201);
    const { invitationId, expiresAt, inviteUrl } = result.data;
    const url = new URL(inviteUrl);
    const token = new URLSearchParams(url.hash.slice(1)).get('token');
    const accept = (user = f.participant, candidate = token) => call(user, 'POST', '/invitations/' + invitationId + '/accept', { token: candidate });
    const revoke = (user = f.operator) => call(user, 'DELETE', route + '/' + invitationId);
    return { ...f, invitationId, expiresAt, token, accept, revoke, route };
  }

  it('consumes one use at the last permitted millisecond', async () => {
    const f = await invitation();
    clock = f.expiresAt - 1;
    expect((await f.accept()).data).toEqual(f.band);
    expect((await f.accept(guest())).statusCode).toBe(409);
    expect((await call(f.participant, 'GET', '/bands')).data).toEqual([f.band]);
  });
  it('lets another manager list and revoke active invitations after a new API instance starts', async () => {
    const f = await invitation();
    const second = (await call(f.operator, 'POST', f.route)).data;
    const third = (await call(f.operator, 'POST', f.route)).data;
    expect((await f.accept()).statusCode).toBe(200);
    expect((await call(f.operator, 'DELETE', f.route + '/' + third.invitationId)).statusCode).toBe(204);

    const reload = createApi({ store, sessions, verifyLine: async id => id, now: () => clock, log: entry => logs.push(entry) });
    const result = await reload({ method: 'GET', path: '/api/v1' + f.route, authorization: 'Bearer ' + f.participant() });
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toEqual([{ invitationId: second.invitationId, expiresAt: second.expiresAt }]);
    expect((await call(f.participant, 'DELETE', f.route + '/' + second.invitationId)).statusCode).toBe(204);
    expect((await call(f.operator, 'GET', f.route)).data).toEqual([]);
  });
  it('limits persisted invitation listing to the target band, current managers, and the valid time window', async () => {
    const f = await invitation();
    const other = await invitation();
    expect((await call(f.participant, 'GET', f.route)).statusCode).toBe(403);
    expect((await api({ method: 'GET', path: '/api/v1' + f.route })).statusCode).toBe(401);
    const list = await call(f.operator, 'GET', f.route);
    expect(list.data).toEqual([{ invitationId: f.invitationId, expiresAt: f.expiresAt }]);
    expect(list.body).not.toContain(other.invitationId);
    expect(list.body).not.toContain(f.token);
    clock = f.expiresAt;
    expect((await call(f.operator, 'GET', f.route)).data).toEqual([]);
  });
  it('rejects an incorrect token, expiration, and changes from an outsider without logging the secret', async () => {
    const f = await invitation();
    expect((await f.accept(f.participant, 'wrong-token')).statusCode).toBe(409);
    expect((await f.revoke(f.participant)).statusCode).toBe(403);
    expect((await call(f.participant, 'POST', f.route)).statusCode).toBe(403);
    clock = f.expiresAt;
    expect((await f.accept()).statusCode).toBe(409);
    expect(JSON.stringify(logs)).not.toContain(f.token);
    expect((await call(f.participant, 'GET', '/bands')).data).toEqual([]);
  });
  it('resolves acceptance and revocation to a single transaction winner', async () => {
    const f = await invitation();
    const outcomes = await Promise.all([f.accept(), f.revoke()]);
    expect(outcomes.filter(result => result.statusCode === 409)).toHaveLength(1);
    expect((await call(f.participant, 'GET', '/bands')).data).toHaveLength(outcomes[0].statusCode === 200 ? 1 : 0);
  });
  it('handles an existing member without adding duplicate memberships', async () => {
    const f = await invitation();
    expect((await f.accept(f.operator)).statusCode).toBe(200);
    expect((await call(f.operator, 'GET', '/bands')).data).toHaveLength(1);
  });

  it('updates an original U1 booking in-place, cancels it, and protects a new booking from a stale cancel', async () => {
    const f = await fixture();
    const initial = (await f.booking()).data;
    const managed = f.managedPath + '/reservations/' + initial.reservationId;
    expect((await call(f.operator, 'PATCH', managed, { quantity: 2 })).data.quantity).toBe(2);
    const cancel = '/me/reservations/' + initial.reservationId + '/cancel';
    expect((await call(f.participant, 'POST', cancel)).data.state).toBe('cancelled');
    const next = (await f.booking()).data;
    expect(next.reservationId).not.toBe(initial.reservationId);
    expect((await call(f.participant, 'POST', cancel)).data.state).toBe('cancelled');
    expect((await store.getEvent(f.event.eventId))?.booked).toBe(1);
    expect((await call(f.operator, 'GET', f.managedPath + '/reservations')).data)
      .toEqual([next, { ...initial, quantity: 2, state: 'cancelled' }]);
  });
  it('enforces the deadline for self-cancel and permits operator changes after it', async () => {
    const f = await fixture();
    const booked = (await f.booking()).data;
    clock = cutoff;
    expect((await call(f.participant, 'POST', '/me/reservations/' + booked.reservationId + '/cancel')).data.code)
      .toBe('DEADLINE_PASSED');
    const managed = f.managedPath + '/reservations/' + booked.reservationId;
    expect((await call(f.operator, 'PATCH', managed, { quantity: 2 })).statusCode).toBe(200);
    expect((await call(f.operator, 'POST', managed + '/cancel')).data.state).toBe('cancelled');
    expect((await call(f.operator, 'PATCH', managed, { quantity: 1 })).data.code).toBe('RESERVATION_CANCELLED');
    expect((await store.getEvent(f.event.eventId))?.booked).toBe(0);
  });
  it('rejects an outsider, another participant, an overbooking, and a name change', async () => {
    const f = await fixture();
    const initial = (await f.booking()).data;
    const managed = f.managedPath + '/reservations/' + initial.reservationId;
    expect((await call(guest(), 'POST', '/me/reservations/' + initial.reservationId + '/cancel')).statusCode).toBe(404);
    expect((await call(f.participant, 'PATCH', managed, { quantity: 2 })).statusCode).toBe(403);
    expect((await call(f.operator, 'PATCH', managed, { quantity: 3 })).data.code).toBe('CAPACITY_EXCEEDED');
    expect((await call(f.operator, 'PATCH', managed, { quantity: 2, reservationName: 'New' })).statusCode).toBe(400);
    expect((await store.getEvent(f.event.eventId))?.booked).toBe(1);
  });
  it('does not restore inventory twice in concurrent cancellations', async () => {
    const f = await fixture();
    const initial = (await f.booking()).data;
    const cancel = '/me/reservations/' + initial.reservationId + '/cancel';
    const results = await Promise.all([call(f.participant, 'POST', cancel), call(f.participant, 'POST', cancel)]);
    expect(results.every(result => result.data.state === 'cancelled')).toBe(true);
    expect((await store.getEvent(f.event.eventId))?.booked).toBe(0);
  });

  it('shares one event-specific venue link with managers only and scopes it to the signed-in guest', async () => {
    const f = await fixture();
    const other = await fixture();
    const managed = f.managedPath + '/check-in';
    const self = f.eventPath + '/check-in';
    const booking = (await f.booking()).data;
    const { token, reservations, open } = (await call(f.operator, 'GET', managed)).data;
    expect(reservations).toEqual([booking]);
    expect(open).toBe(false);
    expect(token).toBeTruthy();
    expect((await call(f.operator, 'GET', managed)).data.token).toBe(token);
    expect((await call(f.participant, 'GET', managed)).statusCode).toBe(403);
    expect((await call(f.participant, 'GET', f.eventPath)).body).not.toContain(token);
    expect((await call(f.operator, 'GET', f.bandEvents + '/' + other.event.eventId + '/check-in')).statusCode).toBe(404);
    expect((await call(f.participant, 'POST', other.eventPath + '/check-in', { token })).statusCode).toBe(403);
    expect((await call(f.participant, 'POST', self, { token: 'wrong' })).statusCode).toBe(403);
    expect((await call(guest(), 'POST', self, { token })).data.reservation).toBeNull();
    expect((await call(f.participant, 'POST', self, { token })).data.reservation).toEqual(booking);
    const input = { token, reservationId: booking.reservationId, count: 1, expectedCount: 0 };
    clock = cutoff;
    expect((await call(guest(), 'PUT', self, input)).statusCode).toBe(404);
    expect((await call(f.participant, 'PUT', managed, input)).statusCode).toBe(403);
    expect((await call(f.participant, 'PUT', self, { ...input, token: undefined })).statusCode).toBe(403);
    expect(JSON.stringify(logs)).not.toContain(token);
  });

  it('checks in a group in parts on the JST event day and keeps both views in sync without changing stock', async () => {
    const f = await fixture();
    const { reservationId } = (await f.booking(f.participant, 2)).data;
    const managed = f.managedPath + '/check-in';
    const self = f.eventPath + '/check-in';
    const { token } = (await call(f.operator, 'GET', managed)).data;
    const input = { reservationId, expectedCount: 0, count: 1 };
    clock = cutoff - 1;
    expect((await call(f.operator, 'PUT', managed, input)).data.code).toBe('CHECK_IN_CLOSED');
    clock = cutoff;
    expect((await call(f.operator, 'PUT', managed, { ...input, count: 0.5 })).statusCode).toBe(400);
    expect((await call(f.operator, 'PUT', managed, { ...input, count: 3 })).statusCode).toBe(409);
    const first = (await call(f.operator, 'PUT', managed, input)).data;
    expect(first.checkIn).toEqual({ count: 1, at: clock, method: 'operator' });
    clock++;
    expect((await call(f.participant, 'PUT', self, { ...input, token })).data.code).toBe('CONCURRENT_UPDATE');
    expect((await call(f.operator, 'PUT', managed, input)).data.code).toBe('CONCURRENT_UPDATE');
    expect((await call(f.operator, 'GET', managed)).data.reservations).toEqual([first]);
    expect((await call(f.participant, 'PUT', self, { ...input, token, expectedCount: 1, count: 0 })).statusCode).toBe(403);
    expect((await call(f.operator, 'PUT', managed, { ...input, count: 2 })).statusCode).toBe(409);
    const path = f.managedPath + '/reservations/' + reservationId;
    expect((await call(f.operator, 'POST', path + '/cancel')).data.code).toBe('ALREADY_CHECKED_IN');
    expect((await call(f.operator, 'PATCH', path, { quantity: 1 })).data.code).toBe('ALREADY_CHECKED_IN');
    expect((await call(f.participant, 'POST', '/me/reservations/' + reservationId + '/cancel')).data.code).toBe('ALREADY_CHECKED_IN');
    clock = cutoff + 86_400_000 - 1;
    const last = (await call(f.participant, 'PUT', self, { ...input, token, count: 2, expectedCount: 1 })).data;
    expect(last.checkIn).toEqual({ count: 2, at: clock, method: 'self' });
    expect((await call(f.operator, 'GET', managed)).data.reservations).toEqual([last]);
    expect((await call(f.participant, 'GET', '/me/reservations')).data).toMatchObject([last]);
    expect((await store.getEvent(f.event.eventId))?.booked).toBe(2);
    clock++;
    expect((await call(f.participant, 'PUT', self, { ...input, token })).data.code).toBe('CHECK_IN_CLOSED');
  });

  it('allows staff corrections, excludes cancelled bookings and refuses stale check-ins', async () => {
    const f = await fixture();
    const booking = (await f.booking()).data;
    const managed = f.managedPath + '/check-in';
    const { token } = (await call(f.operator, 'GET', managed)).data;
    const input = { reservationId: booking.reservationId, expectedCount: 0, count: 1 };
    clock = cutoff;
    const results = await Promise.all([
      call(f.operator, 'PUT', managed, input),
      call(f.participant, 'PUT', f.eventPath + '/check-in', { ...input, token }),
    ]);
    expect(results.map(result => result.statusCode).sort()).toEqual([200, 409]);
    expect((await call(f.participant, 'GET', '/me/reservations')).data[0].checkIn.count).toBe(1);
    expect((await call(f.operator, 'PUT', managed, { ...input, expectedCount: 1, count: 0 })).data).toEqual(booking);
    await call(f.operator, 'POST', f.managedPath + '/reservations/' + booking.reservationId + '/cancel');
    expect((await call(f.operator, 'GET', managed)).data.reservations).toEqual([]);
    expect((await call(f.operator, 'PUT', managed, input)).statusCode).toBe(404);
    expect((await call(f.participant, 'PUT', f.eventPath + '/check-in', { ...input, token })).statusCode).toBe(404);
  });
});
