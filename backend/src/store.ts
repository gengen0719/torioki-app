import { DeleteCommand, GetCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { deadlineAt, type LiveEvent } from './events.js';
import type { Reservation, ReservationStore } from './reservations.js';
import type { Invitation } from './extensions.js';

export type Band = { bandId: string; displayName: string };

export interface Store extends ReservationStore {
  resolveParticipant(participantId: string, lineUserId: string): Promise<void>;
  createBand(participantId: string, band: Band): Promise<void>;
  getBandMembership(participantId: string, bandId: string): Promise<boolean>;
  listBands(participantId: string): Promise<Band[]>;
  getBand(bandId: string): Promise<Band | undefined>;
  createEvent(participantId: string, event: LiveEvent): Promise<boolean>;
  listEvents(bandId: string): Promise<LiveEvent[]>;
  updateEvent(participantId: string, event: LiveEvent): Promise<boolean>;
  listMyReservations(participantId: string): Promise<Reservation[]>;
  getMyReservation(participantId: string, reservationId: string): Promise<Reservation | undefined>;
  listActiveReservations(eventId: string): Promise<Reservation[]>;
  listEventReservations(eventId: string): Promise<Reservation[]>;
  listFollows(id: string): Promise<Band[]>;
  follow(id: string, bandId: string): Promise<boolean>;
  unfollow(id: string, bandId: string): Promise<void>;
  getInvitation(id: string): Promise<Invitation | undefined>;
  listActiveInvitations(bandId: string, now: number): Promise<Pick<Invitation, 'invitationId' | 'expiresAt'>[]>;
  createInvitation(actor: string, invitation: Invitation): Promise<boolean>;
  updateInvitation(invitation: Invitation, actor: string, now: number, accept: boolean): Promise<boolean>;
  findEventReservation(eventId: string, reservationId: string): Promise<{ value: Reservation; participantId?: string } | undefined>;
  getActiveReservation(eventId: string, participantId: string): Promise<Reservation | undefined>;
  recordCheckIn(input: ReservationWrite): Promise<boolean>;
  changeReservation(input: ReservationChange): Promise<boolean>;
}

type ReservationWrite = {
  event: LiveEvent;
  before: Reservation;
  after: Reservation;
  participantId: string;
  operator?: string;
};

type ReservationChange = ReservationWrite & { now: number };

const participant = (id: string) => 'PARTICIPANT#' + id;
const band = (id: string) => 'BAND#' + id;
const event = (id: string) => 'EVENT#' + id;
const booking = (id: string) => 'RESERVATION#' + id;
const follow = (id: string) => 'FOLLOW#' + id;
const invite = (id: string) => 'INVITATION#' + id;
const history = (id: string) => 'HISTORY#' + id;

export function createDynamoStore(client: DynamoDBDocumentClient, table: string): Store {
  async function get<T>(pk: string, sk: string): Promise<T | undefined> {
    const result = await client.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }));
    return result.Item?.data as T | undefined;
  }

  async function listEntries<T>(pk: string, prefix: string): Promise<Array<{ sk: string; data: T }>> {
    const records: Array<{ sk: string; data: T }> = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const result = await client.send(new QueryCommand({
        TableName: table, ConsistentRead: true, ExclusiveStartKey: cursor,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)',
        ExpressionAttributeValues: { ':pk': pk, ':sk': prefix },
      }));
      records.push(...(result.Items ?? []).map(item => ({ sk: item.sk as string, data: item.data as T })));
      cursor = result.LastEvaluatedKey;
    } while (cursor);
    return records;
  }

  async function list<T>(pk: string, prefix: string): Promise<T[]> {
    return (await listEntries<T>(pk, prefix)).map(item => item.data);
  }

  function reservationWrite(pk: string, sk: string, before: Reservation, after?: Reservation) {
    const condition = {
      TableName: table,
      // A concurrent arrival, amendment or cancellation must invalidate both writes.
      ConditionExpression: '#data = :before',
      ExpressionAttributeNames: { '#data': 'data' },
      ExpressionAttributeValues: { ':before': before },
    };
    return after
      ? { Put: { ...condition, Item: { pk, sk, data: after } } }
      : { Delete: { ...condition, Key: { pk, sk } } };
  }

  function put(pk: string, sk: string, data: unknown) {
    return { Put: { TableName: table, Item: { pk, sk, data }, ConditionExpression: 'attribute_not_exists(pk)' } };
  }

  function membershipCheck(participantId: string, bandId: string) {
    return { ConditionCheck: {
      TableName: table, Key: { pk: participant(participantId), sk: band(bandId) },
      ConditionExpression: 'attribute_exists(pk)',
    } };
  }

  async function transact(items: NonNullable<TransactWriteCommand['input']['TransactItems']>) {
    try {
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return true;
    } catch (error) {
      if (error instanceof TransactionCanceledException && error.CancellationReasons?.some(reason =>
        reason.Code === 'ConditionalCheckFailed' || reason.Code === 'TransactionConflict')) return false;
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  return {
    async resolveParticipant(participantId, lineUserId) {
      await client.send(new UpdateCommand({
        TableName: table, Key: { pk: participant(participantId), sk: 'PROFILE' },
        UpdateExpression: 'SET #data = if_not_exists(#data, :profile), lineUserId = :lineUserId',
        ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':profile': { participantId }, ':lineUserId': lineUserId },
      }));
    },
    async createBand(participantId, value) {
      if (!await transact([put(band(value.bandId), 'DETAIL', value), put(participant(participantId), band(value.bandId), value)])) {
        throw new Error('Failed to create band and membership');
      }
    },
    async getBandMembership(participantId, bandId) {
      return Boolean(await get<Band>(participant(participantId), band(bandId)));
    },
    listBands: id => list<Band>(participant(id), 'BAND#'),
    getBand: id => get<Band>(band(id), 'DETAIL'),
    getEvent: id => get<LiveEvent>(event(id), 'DETAIL'),
    listEvents: async id => {
      const eventIds = await list<string>(band(id), 'EVENT#');
      const events = await Promise.all(eventIds.map(eventId => get<LiveEvent>(event(eventId), 'DETAIL')));
      return events.filter(value => value !== undefined);
    },
    createEvent: (participantId, value) => transact([
      membershipCheck(participantId, value.bandId), put(event(value.eventId), 'DETAIL', value),
      put(band(value.bandId), event(value.eventId), value.eventId),
    ]),
    updateEvent: (participantId, value) => transact([
      membershipCheck(participantId, value.bandId),
      { Put: {
        TableName: table, Item: { pk: event(value.eventId), sk: 'DETAIL', data: value },
        ConditionExpression: '#data.revision = :revision AND #data.booked <= :capacity',
        ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':revision': value.revision - 1, ':capacity': value.capacity },
      } },
    ]),
    getActiveReservation: (eventId, participantId) => get<Reservation>(event(eventId), booking(participantId)),
    async hasReservation(eventId, participantId) {
      return Boolean(await get<Reservation>(event(eventId), booking(participantId)));
    },
    commitReservation: (expected, participantId, value, now) => transact([
      { Put: {
        TableName: table,
        Item: {
          pk: event(expected.eventId), sk: 'DETAIL',
          data: { ...expected, booked: expected.booked + value.quantity, revision: expected.revision + 1 },
        },
        ConditionExpression: '#data.revision = :revision AND #data.publicationState = :published AND #data.reservationDeadlineDate = :date AND :now < :deadline AND #data.booked <= :remaining',
        ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: {
          ':revision': expected.revision, ':published': 'published', ':date': expected.reservationDeadlineDate,
          ':now': now, ':deadline': deadlineAt(expected.reservationDeadlineDate), ':remaining': expected.capacity - value.quantity,
        },
      } },
      put(event(expected.eventId), booking(participantId), value),
      put(participant(participantId), booking(value.reservationId), value),
    ]),
    listMyReservations: id => list<Reservation>(participant(id), 'RESERVATION#'),
    getMyReservation: (id, reservationId) => get<Reservation>(participant(id), booking(reservationId)),
    listActiveReservations: id => list<Reservation>(event(id), 'RESERVATION#'),
    async listEventReservations(id) {
      const partition = event(id);
      const active = await list<Reservation>(partition, 'RESERVATION#');
      const cancelled = await list<Reservation>(partition, 'HISTORY#');
      return [...new Map([...active, ...cancelled].map(value => [value.reservationId, value])).values()];
    },
    listFollows: id => list<Band>(participant(id), 'FOLLOW#'),
    async follow(id, bandId) {
      const value = await get<Band>(band(bandId), 'DETAIL');
      if (!value) return false;
      await client.send(new UpdateCommand({
        TableName: table, Key: { pk: participant(id), sk: follow(bandId) },
        UpdateExpression: 'SET #data = :value',
        ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':value': value },
      }));
      return true;
    },
    async unfollow(id, bandId) {
      await client.send(new DeleteCommand({ TableName: table, Key: { pk: participant(id), sk: follow(bandId) } }));
    },
    getInvitation: id => get<Invitation>(invite(id), 'DETAIL'),
    async listActiveInvitations(bandId, now) {
      const invitations: Pick<Invitation, 'invitationId' | 'expiresAt'>[] = [];
      let cursor: Record<string, unknown> | undefined;
      // Existing invitation records are keyed by invitation ID, with no band index.
      do {
        const result = await client.send(new ScanCommand({
          TableName: table, ConsistentRead: true, ExclusiveStartKey: cursor,
          FilterExpression: 'begins_with(pk, :prefix) AND sk = :detail AND #data.bandId = :band AND #data.#state = :open AND #data.expiresAt > :now',
          ProjectionExpression: '#data.invitationId, #data.expiresAt',
          ExpressionAttributeNames: { '#data': 'data', '#state': 'state' },
          ExpressionAttributeValues: { ':prefix': 'INVITATION#', ':detail': 'DETAIL', ':band': bandId, ':open': 'open', ':now': now },
        }));
        for (const item of result.Items ?? []) {
          const { invitationId, expiresAt } = item.data;
          invitations.push({ invitationId, expiresAt });
        }
        cursor = result.LastEvaluatedKey;
      } while (cursor);
      return invitations.sort((left, right) => left.expiresAt - right.expiresAt || left.invitationId.localeCompare(right.invitationId));
    },
    createInvitation: (actor, invitation) => transact([
      membershipCheck(actor, invitation.bandId),
      put(invite(invitation.invitationId), 'DETAIL', invitation),
    ]),
    async updateInvitation(invitation, actor, now, accept) {
      const value = accept ? await get<Band>(band(invitation.bandId), 'DETAIL') : undefined;
      if (accept && !value) return false;
      return transact([
        { Put: {
          TableName: table, Item: {
            pk: invite(invitation.invitationId), sk: 'DETAIL',
            data: { ...invitation, state: accept ? 'accepted' : 'revoked' },
          },
          ConditionExpression: '#data.#state = :open AND #data.expiresAt > :now AND #data.tokenDigest = :digest',
          ExpressionAttributeNames: { '#data': 'data', '#state': 'state' },
          ExpressionAttributeValues: { ':open': 'open', ':now': now, ':digest': invitation.tokenDigest },
        } },
        value ? { Update: {
          TableName: table, Key: { pk: participant(actor), sk: band(invitation.bandId) },
          UpdateExpression: 'SET #data = if_not_exists(#data, :band)',
          ExpressionAttributeNames: { '#data': 'data' },
          ExpressionAttributeValues: { ':band': value },
        } } : membershipCheck(actor, invitation.bandId),
      ]);
    },
    async findEventReservation(eventId, reservationId) {
      const partition = event(eventId);
      const active = (await listEntries<Reservation>(partition, 'RESERVATION#'))
        .find(entry => entry.data.reservationId === reservationId);
      if (active) return { value: active.data, participantId: active.sk.slice('RESERVATION#'.length) };
      const cancelled = await get<Reservation>(partition, history(reservationId));
      return cancelled && { value: cancelled };
    },
    recordCheckIn({ event: current, before, after, participantId, operator }) {
      const pk = event(current.eventId);
      return transact([
        ...(operator ? [membershipCheck(operator, current.bandId)] : []),
        { ConditionCheck: {
          TableName: table, Key: { pk, sk: 'DETAIL' },
          ConditionExpression: '#data.eventAt = :at AND #data.publicationState = :published AND #data.bandId = :band',
          ExpressionAttributeNames: { '#data': 'data' },
          ExpressionAttributeValues: { ':at': current.eventAt, ':published': 'published', ':band': current.bandId },
        } },
        reservationWrite(pk, booking(participantId), before, after),
        reservationWrite(participant(participantId), booking(before.reservationId), before, after),
      ]);
    },
    changeReservation({ event: current, before, after, participantId, operator, now }) {
      const pk = event(current.eventId);
      const cancelled = after.state === 'cancelled';
      const booked = current.booked - before.quantity + (cancelled ? 0 : after.quantity);
      return transact([
        ...(operator ? [membershipCheck(operator, current.bandId)] : []),
        { Put: {
          TableName: table,
          Item: { pk, sk: 'DETAIL', data: { ...current, booked, revision: current.revision + 1 } },
          ConditionExpression: '#data.revision = :revision' + (operator ? '' : ' AND :now < :deadline'),
          ExpressionAttributeNames: { '#data': 'data' },
          ExpressionAttributeValues: {
            ':revision': current.revision,
            ...(operator ? {} : { ':now': now, ':deadline': deadlineAt(current.reservationDeadlineDate) }),
          },
        } },
        reservationWrite(pk, booking(participantId), before, cancelled ? undefined : after),
        reservationWrite(participant(participantId), booking(before.reservationId), before, after),
        ...(cancelled ? [put(pk, history(after.reservationId), after)] : []),
      ]);
    },
  };
}
