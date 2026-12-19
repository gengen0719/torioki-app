import { randomUUID } from 'node:crypto';
import { ApiError, applyEventPatch, eventInput, eventView, publicFields, requiredText, type LiveEvent } from './events.js';
import { checkInOpen, recordCheckIn } from './check-in.js';
import { reserve } from './reservations.js';
import { changeReservation } from './reservation-changes.js';
import { eventPage, invitationDigest, issueInvitation } from './extensions.js';
import { deleteEventImage, uploadEventImage, type ImageStore } from './images.js';
import type { createSessionService, createLineVerifier } from './auth.js';
import type { Store } from './store.js';

interface Request {
  method: string;
  path: string;
  query?: string;
  authorization?: string;
  body?: string;
  requestId?: string;
  shareOrigin?: string;
}

interface Dependencies {
  store: Store;
  imageStore?: ImageStore;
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

function response(statusCode: number, value?: unknown, extraHeaders?: Record<string, string>): {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
} {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
    body: value === undefined ? '' : JSON.stringify(value),
  };
}

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Resource not found');
const forbidden = () => new ApiError(403, 'FORBIDDEN', 'Band management access is required');
const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'A valid session is required');

export function createApi({ store, imageStore, sessions, verifyLine, now, log, shareOrigin: configuredShareOrigin }: Dependencies) {
  async function requireMembership(actor: string, bandId: string) {
    if (!await store.getBandMembership(actor, bandId)) throw forbidden();
  }

  async function bandEvent(bandId: string, eventId: string) {
    const current = await store.getEvent(eventId);
    if (current?.bandId !== bandId) throw notFound();
    return current;
  }

  return async function handle(request: Request) {
    const shareOrigin = configuredShareOrigin || request.shareOrigin;
    const eventFields = (event: LiveEvent) => ({
      ...publicFields(event),
      ...(shareOrigin && event.publicationState === 'published'
        ? { shareUrl: new URL('/events/' + event.eventId, shareOrigin).href }
        : {}),
    });
    let operation = 'unmatched';

    try {
      const { method, path } = request;
      if (!path.startsWith('/api/v1/')) throw notFound();
      if (method === 'POST' && path === '/api/v1/session') {
        operation = 'session';
        const subject = await verifyLine(requiredText(bodyOf(request).idToken, 8192), now());
        if (!subject) throw unauthorized();
        const session = sessions.issue(subject, now());
        await store.resolveParticipant(session.participantId, subject);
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

      if (path === '/api/v1/me/follows' && method === 'GET') {
        operation = 'follows';
        return response(200, await store.listFollows(actor));
      }
      const followRoute = /^\/api\/v1\/me\/follows\/([\w-]+)$/.exec(path);
      if (followRoute && (method === 'PUT' || method === 'DELETE')) {
        operation = 'follows';
        if (method === 'DELETE') await store.unfollow(actor, followRoute[1]);
        else if (!await store.follow(actor, followRoute[1])) throw notFound();
        return response(204);
      }
      if (path === '/api/v1/events' && method === 'GET') {
        operation = 'followed-events';
        const query = new URLSearchParams(request.query);
        const follows = await store.listFollows(actor);
        const items = await Promise.all(follows.map(band => store.listEvents(band.bandId)));
        const page = eventPage(items.flat(), query.get('limit') ?? undefined, query.get('cursor') ?? undefined);
        return response(200, page.events.map(eventFields), page.cursor ? { 'x-next-cursor': page.cursor } : undefined);
      }

      const invitationRoute = /^\/api\/v1\/bands\/([\w-]+)\/invitations(?:\/([\w-]+))?$/.exec(path);
      const invitationUnavailable = () => new ApiError(409, 'INVITATION_UNAVAILABLE', 'The invitation is no longer available');
      if (invitationRoute) {
        operation = 'manage-invitation';
        const [, bandId, invitationId] = invitationRoute;
        await requireMembership(actor, bandId);
        if (!invitationId && method === 'GET') {
          return response(200, await store.listActiveInvitations(bandId, now()));
        }
        if (!invitationId && method === 'POST') {
          if (!shareOrigin) throw new Error('An invitation origin must be configured');
          const { invitation, token } = issueInvitation(bandId, now());
          if (!await store.createInvitation(actor, invitation)) throw forbidden();
          const url = new URL('/invitations/' + invitation.invitationId, shareOrigin);
          url.hash = new URLSearchParams({ token }).toString();
          return response(201, { invitationId: invitation.invitationId, inviteUrl: url.href, expiresAt: invitation.expiresAt });
        }
        if (invitationId && method === 'DELETE') {
          const invitation = await store.getInvitation(invitationId);
          if (invitation?.bandId !== bandId) throw notFound();
          if (invitation.state !== 'open' || !await store.updateInvitation(invitation, actor, now(), false)) {
            await requireMembership(actor, bandId);
            throw invitationUnavailable();
          }
          return response(204);
        }
      }
      const acceptRoute = /^\/api\/v1\/invitations\/([\w-]+)\/accept$/.exec(path);
      if (acceptRoute && method === 'POST') {
        operation = 'accept-invitation';
        const token = requiredText(bodyOf(request).token);
        const invitation = await store.getInvitation(acceptRoute[1]);
        if (invitation?.state !== 'open' || invitation.tokenDigest !== invitationDigest(token)) throw invitationUnavailable();
        const band = await store.getBand(invitation.bandId);
        if (!band || !await store.updateInvitation(invitation, actor, now(), true)) throw invitationUnavailable();
        return response(200, band);
      }

      const reception = /^\/api\/v1\/(?:bands\/([\w-]+)\/)?events\/([\w-]+)\/check-in$/.exec(path);
      if (reception) {
        const [, bandId, eventId] = reception;
        operation = bandId ? 'manage-check-in' : 'self-check-in';
        if (bandId) await requireMembership(actor, bandId);
        const input = method === 'GET' ? {} : bodyOf(request);
        if (!bandId && !sessions.validCheckInToken(eventId, input.token)) {
          throw new ApiError(403, 'INVALID_CHECK_IN_LINK', 'Invalid venue link');
        }
        const event = bandId ? await bandEvent(bandId, eventId) : await store.getEvent(eventId);
        if (event?.publicationState !== 'published') throw notFound();
        if (method === 'PUT') {
          return response(200, await recordCheckIn(store, event, actor, Boolean(bandId), input, now));
        }
        const info = { event: publicFields(event), open: checkInOpen(event, now()) };
        if (bandId && method === 'GET') {
          const reservations = await store.listActiveReservations(eventId);
          return response(200, { ...info, token: sessions.checkInToken(eventId), reservations });
        }
        if (!bandId && method === 'POST') {
          const reservation = await store.getActiveReservation(eventId, actor);
          return response(200, { ...info, reservation: reservation ?? null });
        }
        throw notFound();
      }

      const managedChange = /^\/api\/v1\/bands\/([\w-]+)\/events\/([\w-]+)\/reservations\/([\w-]+)(\/cancel)?$/.exec(path);
      if (managedChange) {
        const [, bandId, eventId, reservationId, cancel] = managedChange;
        const target = { actor, bandId, eventId, reservationId };
        operation = 'manage-reservation';
        if (cancel && method === 'POST') {
          return response(200, await changeReservation(store, { ...target, kind: 'operator-cancel' }, now));
        }
        if (!cancel && method === 'PATCH') {
          return response(200, await changeReservation(store, { ...target, kind: 'operator-amend', patch: bodyOf(request) }, now));
        }
      }

      const imageRoute = /^\/api\/v1\/bands\/([\w-]+)\/event-images$/.exec(path);
      if (imageRoute && method === 'POST') {
        operation = 'event-image-upload';
        const [, bandId] = imageRoute;
        await requireMembership(actor, bandId);
        if (!imageStore) throw new ApiError(503, 'IMAGE_UPLOAD_UNAVAILABLE', 'Image uploads are unavailable');
        return response(201, await uploadEventImage(imageStore, bandId, bodyOf(request)));
      }

      const managedRoute = /^\/api\/v1\/bands\/([\w-]+)\/events(?:\/([\w-]+)(?:\/(publish|reservations))?)?$/.exec(path);
      if (managedRoute) {
        operation = 'managed-events';
        const [, bandId, eventId, action] = managedRoute;
        await requireMembership(actor, bandId);
        if (!eventId && method === 'GET') return response(200, (await store.listEvents(bandId)).map(eventFields));
        if (!eventId && method === 'POST') {
          const event: LiveEvent = {
            ...eventInput(bodyOf(request), bandId), bandId, eventId: randomUUID(),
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
            if (await store.updateEvent(actor, event)) {
              if (imageStore && current.imageUrl && current.imageUrl !== event.imageUrl) {
                try {
                  await deleteEventImage(imageStore, bandId, current.imageUrl);
                } catch {
                  log({
                    requestId: request.requestId ?? randomUUID(), operation: 'event-image-delete',
                    outcome: 'IMAGE_DELETE_FAILED', timestamp: new Date(now()).toISOString(),
                  });
                }
              }
              return response(200, eventFields(event));
            }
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
      const ownCancel = /^\/api\/v1\/me\/reservations\/([\w-]+)\/cancel$/.exec(path);
      if (ownCancel && method === 'POST') {
        operation = 'my-reservation-cancel';
        return response(200, await changeReservation(store, { actor, reservationId: ownCancel[1], kind: 'self-cancel' }, now));
      }
      if (ownRoute && method === 'GET') {
        operation = 'my-reservations';
        const reservationId = ownRoute[1];
        if (!reservationId) {
          const reservations = await store.listMyReservations(actor);
          const eventIds = new Set(reservations.map(item => item.eventId));
          const events = new Map(await Promise.all(Array.from(eventIds, async eventId =>
            [eventId, await store.getEvent(eventId)] as const,
          )));
          return response(200, reservations.map(item => {
            const event = events.get(item.eventId);
            return { ...item, eventTitle: event?.title ?? null, eventAt: event?.eventAt ?? null };
          }));
        }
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
