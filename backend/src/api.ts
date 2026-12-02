import { randomUUID } from 'node:crypto';
import { ApiError, applyEventPatch, eventInput, eventView, publicFields, requiredText, type LiveEvent } from './events.js';
import { reserve } from './reservations.js';
import type { createSessionService, createLineVerifier } from './auth.js';
import type { Store } from './store.js';

interface Request {
  method: string;
  path: string;
  authorization?: string;
  body?: string;
  requestId?: string;
}

interface Dependencies {
  store: Store;
  sessions: ReturnType<typeof createSessionService>;
  verifyLine: ReturnType<typeof createLineVerifier>;
  now: () => number;
  log: (entry: { requestId: string; operation: string; outcome: string; timestamp: string }) => void;
  shareOrigin?: string;
}

function bodyOf({ body }: Request): Record<string, unknown> {
  try {
    const object = JSON.parse(body ?? '');
    if (object && typeof object === 'object' && !Array.isArray(object)) return object;
  } catch {
    // JSON parse errors are reported with the same public validation response.
  }
  throw new ApiError(400, 'INVALID_INPUT', 'A JSON object is required');
}

function response(statusCode: number, value: unknown) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: JSON.stringify(value),
  };
}

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Resource not found');
const forbidden = () => new ApiError(403, 'FORBIDDEN', 'Band management access is required');
const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'A valid session is required');

export function createApi({ store, sessions, verifyLine, now, log, shareOrigin }: Dependencies) {
  const eventFields = (event: LiveEvent) => ({
    ...publicFields(event),
    ...(shareOrigin && event.publicationState === 'published'
      ? { shareUrl: new URL('/events/' + event.eventId, shareOrigin).href }
      : {}),
  });

  async function requireMembership(actor: string, bandId: string) {
    if (!await store.getBandMembership(actor, bandId)) throw forbidden();
  }

  async function bandEvent(bandId: string, eventId: string) {
    const current = await store.getEvent(eventId);
    if (current?.bandId !== bandId) throw notFound();
    return current;
  }

  return async function handle(request: Request) {
    let operation = 'unmatched';

    try {
      const { method, path } = request;
      if (!path.startsWith('/api/v1/')) throw notFound();
      if (method === 'POST' && path === '/api/v1/session') {
        operation = 'session';
        const subject = await verifyLine(requiredText(bodyOf(request).idToken, 8192), now());
        if (!subject) throw unauthorized();
        const session = sessions.issue(subject, now());
        await store.resolveParticipant(session.participantId);
        return response(200, { token: session.token, expiresAt: session.expiresAt });
      }

      const token = /^Bearer ([^\s]+)$/.exec(request.authorization ?? '')?.[1];
      const actor = token && sessions.read(token, now());
      if (!actor) throw unauthorized();

      if (path === '/api/v1/bands') {
        operation = 'bands';
        if (method === 'GET') return response(200, await store.listBands(actor));
        if (method === 'POST') {
          const band = { bandId: randomUUID(), displayName: requiredText(bodyOf(request).displayName) };
          await store.createBand(actor, band);
          return response(201, band);
        }
      }

      const managedRoute = /^\/api\/v1\/bands\/([\w-]+)\/events(?:\/([\w-]+)(?:\/(publish|reservations))?)?$/.exec(path);
      if (managedRoute) {
        operation = 'managed-events';
        const [, bandId, eventId, action] = managedRoute;
        await requireMembership(actor, bandId);
        if (!eventId && method === 'GET') return response(200, (await store.listEvents(bandId)).map(eventFields));
        if (!eventId && method === 'POST') {
          const event: LiveEvent = {
            ...eventInput(bodyOf(request)), bandId, eventId: randomUUID(),
            booked: 0, revision: 1, publicationState: 'draft',
          };
          if (!await store.createEvent(actor, event)) throw forbidden();
          return response(201, eventFields(event));
        }
        if (eventId && action === 'reservations' && method === 'GET') {
          await bandEvent(bandId, eventId);
          return response(200, await store.listEventReservations(eventId));
        }
        if (eventId && ((!action && method === 'PATCH') || (action === 'publish' && method === 'POST'))) {
          const patch = action ? undefined : bodyOf(request);
          for (let attempt = 0; attempt < 4; attempt++) {
            const current = await bandEvent(bandId, eventId);
            if (action && current.publicationState === 'published') return response(200, eventFields(current));
            const event = patch
              ? applyEventPatch(current, patch)
              : { ...current, publicationState: 'published' as const, revision: current.revision + 1 };
            if (await store.updateEvent(actor, event)) return response(200, eventFields(event));
            await requireMembership(actor, bandId);
          }
          throw new ApiError(409, 'CONCURRENT_UPDATE', 'The event changed while it was being updated');
        }
      }

      const publicRoute = /^\/api\/v1\/events\/([\w-]+)(\/reservations)?$/.exec(path);
      if (publicRoute) {
        operation = 'event-reservation';
        const [, eventId, reservations] = publicRoute;
        if (reservations && method === 'POST') {
          return response(201, await reserve(store, actor, eventId, bodyOf(request), now));
        }
        if (!reservations && method === 'GET') {
          const event = await store.getEvent(eventId);
          if (event?.publicationState !== 'published') throw notFound();
          const active = await store.hasReservation(eventId, actor);
          return response(200, { ...eventFields(event), ...eventView(event, active, now()) });
        }
      }

      const ownRoute = /^\/api\/v1\/me\/reservations(?:\/([\w-]+))?$/.exec(path);
      if (ownRoute && method === 'GET') {
        operation = 'my-reservations';
        const reservationId = ownRoute[1];
        if (!reservationId) return response(200, await store.listMyReservations(actor));
        const entry = await store.getMyReservation(actor, reservationId);
        if (!entry) throw notFound();
        return response(200, entry);
      }
      throw notFound();
    } catch (error) {
      const result = error instanceof ApiError ? error : new ApiError(500, 'INTERNAL_ERROR', 'The operation could not be completed');
      log({
        requestId: request.requestId ?? randomUUID(), operation, outcome: result.code, timestamp: new Date(now()).toISOString(),
      });
      return response(result.status, { code: result.code, message: result.message });
    }
  };
}
