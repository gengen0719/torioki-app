import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { deadlineAt, type LiveEvent } from './events.js';
import type { Reservation, ReservationStore } from './reservations.js';

export type Band = { bandId: string; displayName: string };

export interface Store extends ReservationStore {
  resolveParticipant(participantId: string): Promise<void>;
  createBand(participantId: string, band: Band): Promise<void>;
  getBandMembership(participantId: string, bandId: string): Promise<boolean>;
  listBands(participantId: string): Promise<Band[]>;
  createEvent(participantId: string, event: LiveEvent): Promise<boolean>;
  listEvents(bandId: string): Promise<LiveEvent[]>;
  updateEvent(participantId: string, event: LiveEvent): Promise<boolean>;
  listMyReservations(participantId: string): Promise<Reservation[]>;
  getMyReservation(participantId: string, reservationId: string): Promise<Reservation | undefined>;
  listEventReservations(eventId: string): Promise<Reservation[]>;
}

const participant = (id: string) => 'PARTICIPANT#' + id;
const band = (id: string) => 'BAND#' + id;
const event = (id: string) => 'EVENT#' + id;
const booking = (id: string) => 'RESERVATION#' + id;

export function createDynamoStore(client: DynamoDBDocumentClient, table: string): Store {
  async function get<T>(pk: string, sk: string): Promise<T | undefined> {
    const result = await client.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }));
    return result.Item?.data as T | undefined;
  }

  async function list<T>(pk: string, prefix: string): Promise<T[]> {
    const records: T[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const result = await client.send(new QueryCommand({
        TableName: table, ConsistentRead: true, ExclusiveStartKey: cursor,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)',
        ExpressionAttributeValues: { ':pk': pk, ':sk': prefix },
      }));
      records.push(...(result.Items ?? []).map(item => item.data as T));
      cursor = result.LastEvaluatedKey;
    } while (cursor);
    return records;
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
    async resolveParticipant(participantId) {
      await client.send(new UpdateCommand({
        TableName: table, Key: { pk: participant(participantId), sk: 'PROFILE' },
        UpdateExpression: 'SET #data = if_not_exists(#data, :profile)', ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':profile': { participantId } },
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
    listEventReservations: id => list<Reservation>(event(id), 'RESERVATION#'),
  };
}
