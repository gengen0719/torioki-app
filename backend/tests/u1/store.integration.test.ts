import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyEventPatch, deadlineAt, type LiveEvent } from '../../src/events.js';
import { reserve } from '../../src/reservations.js';
import { createDynamoStore } from '../../src/store.js';
import { createApi } from '../../src/api.js';
import { createSessionService } from '../../src/auth.js';

describe.skipIf(!process.env.DYNAMODB_LOCAL_ENDPOINT)('DynamoDB reservation transactions', () => {
  const client = new DynamoDBClient({
    endpoint: process.env.DYNAMODB_LOCAL_ENDPOINT, region: 'ap-northeast-1', maxAttempts: 1,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  const table = 'torioki-test-' + randomUUID();
  const store = createDynamoStore(DynamoDBDocumentClient.from(client), table);
  const participant = () => randomUUID();
  const input = { reservationName: 'Guest', quantity: 1 };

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

  async function fixture(capacity = 1) {
    const owner = participant();
    const event: LiveEvent = {
      eventId: randomUUID(), bandId: randomUUID(), title: 'Live', venue: 'Hall',
      eventAt: '2027-03-21T03:00:00Z', reservationDeadlineDate: '2027-03-20',
      revision: 1, booked: 0, capacity, price: 1500, publicationState: 'published',
    };
    await store.resolveParticipant(owner, 'line-' + owner);
    await store.createBand(owner, { bandId: event.bandId, displayName: 'Band' });
    expect(await store.getBandMembership(owner, event.bandId)).toBe(true);
    expect(await store.listBands(owner)).toHaveLength(1);
    expect(await store.createEvent(owner, event)).toBe(true);
    expect(await store.listEvents(event.bandId)).toEqual([event]);
    return { owner, event, clock: () => deadlineAt(event.reservationDeadlineDate) - 1 };
  }

  it('commits only one request competing for the last ticket and stores both reservation views', async () => {
    const { event, clock } = await fixture();
    const participants = [participant(), participant()];
    const results = await Promise.allSettled(participants.map(actor => reserve(store, actor, event.eventId, input, clock)));
    const winner = results.findIndex(result => result.status === 'fulfilled');
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const bookings = await store.listMyReservations(participants[winner]);
    expect(bookings).toHaveLength(1);
    expect(await store.getMyReservation(participants[winner], bookings[0].reservationId)).toEqual(bookings[0]);
    expect(await store.getMyReservation(participants[1 - winner], bookings[0].reservationId)).toBeUndefined();
    expect(await store.listEventReservations(event.eventId)).toEqual(bookings);
    expect(await store.getEvent(event.eventId)).toMatchObject({ booked: 1 });
  });
  it('checks membership within the event update', async () => {
    const { event } = await fixture();
    expect(await store.updateEvent(participant(), applyEventPatch(event, { title: 'changed' }))).toBe(false);
    expect(await store.getEvent(event.eventId)).toEqual(event);
  });
  it('stores an event image and removes the attribute when cleared', async () => {
    const { owner, event } = await fixture();
    const imageUrl = '/event-images/' + event.bandId + '/flyer.webp';
    const withImage = applyEventPatch(event, { imageUrl });
    expect(await store.updateEvent(owner, withImage)).toBe(true);
    expect(await store.getEvent(event.eventId)).toMatchObject({ imageUrl });
    expect(await store.listEvents(event.bandId)).toMatchObject([{ imageUrl }]);
    expect(await store.updateEvent(owner, applyEventPatch(withImage, { imageUrl: null }))).toBe(true);
    expect(await store.getEvent(event.eventId)).not.toHaveProperty('imageUrl');
  });
  it('preserves the invariant when capacity reduction and booking race', async () => {
    const { owner, event, clock } = await fixture(2);
    await Promise.allSettled([
      reserve(store, participant(), event.eventId, { ...input, quantity: 2 }, clock),
      store.updateEvent(owner, applyEventPatch(event, { capacity: 1 })),
    ]);
    const result = (await store.getEvent(event.eventId))!;
    expect(result.booked).toBeLessThanOrEqual(result.capacity);
    expect(result.booked === 2 || result.capacity === 1).toBe(true);
  });
  it('carries the owner and guest from LINE sessions to a published booking and scoped lists', async () => {
    const sessions = createSessionService(Buffer.alloc(32, 3).toString('base64url'));
    const api = createApi({
      store, sessions, verifyLine: async identity => identity,
      now: () => Date.parse('2027-03-20T10:00:00Z'), log: () => undefined,
      shareOrigin: 'https://staging.example.test',
    });
    async function call(method: string, path: string, token?: string, body?: unknown) {
      const result = await api({
        method, path: '/api/v1' + path, authorization: token ? 'Bearer ' + token : undefined,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: result.statusCode, data: JSON.parse(result.body) };
    }

    const operator = (await call('POST', '/session', undefined, { idToken: participant() })).data.token;
    const guest = (await call('POST', '/session', undefined, { idToken: participant() })).data.token;
    const { status, data: band } = await call('POST', '/bands', operator, { displayName: 'Example band' });
    expect(status).toBe(201);
    expect(await call('GET', '/bands', operator)).toEqual({ status: 200, data: [band] });
    const route = '/bands/' + band.bandId + '/events';
    const draft = await call('POST', route, operator, {
      title: 'Live', venue: 'Hall', eventAt: '2027-03-21T03:00:00Z',
      reservationDeadlineDate: '2027-03-20', capacity: 2, price: 1500,
    });
    expect(draft.status).toBe(201);
    const eventId = draft.data.eventId;
    expect(await call('GET', route, operator)).toEqual({ status: 200, data: [draft.data] });
    const eventRoute = '/events/' + eventId;
    const managed = route + '/' + eventId;
    expect((await call('GET', eventRoute, guest)).status).toBe(404);
    expect((await call('POST', managed + '/publish', guest)).status).toBe(403);
    const published = await call('POST', managed + '/publish', operator);
    expect(published.data.shareUrl).toBe('https://staging.example.test' + eventRoute);
    expect((await call('GET', eventRoute, guest)).data.canReserve).toBe(true);
    expect((await call('PATCH', managed, operator, { capacity: 1 })).status).toBe(200);
    const reservation = await call('POST', eventRoute + '/reservations', guest, input);
    expect(reservation.status).toBe(201);
    expect((await call('GET', eventRoute, guest)).data.hasActiveReservation).toBe(true);
    expect((await call('GET', '/me/reservations', guest)).data).toEqual([
      { ...reservation.data, eventTitle: 'Live', eventAt: draft.data.eventAt },
    ]);
    expect((await call('GET', '/me/reservations/' + reservation.data.reservationId, guest)).data).toEqual(reservation.data);
    expect((await call('GET', '/me/reservations/' + reservation.data.reservationId, operator)).status).toBe(404);
    expect((await call('GET', managed + '/reservations', operator)).data).toEqual([reservation.data]);
    expect((await call('GET', managed + '/reservations', guest)).status).toBe(403);
  });
});
