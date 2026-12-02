import { describe, expect, it } from 'vitest';
import { eventPage, issueInvitation, invitationDigest } from '../../src/extensions.js';
import type { LiveEvent } from '../../src/events.js';

const first: LiveEvent = {
  eventId: 'event-a', bandId: 'band-a', eventAt: '2027-03-21T12:00:00Z',
  title: 'Live', venue: 'Hall', reservationDeadlineDate: '2027-03-20',
  revision: 1, capacity: 5, booked: 0, publicationState: 'published',
};
describe('followed public event pages', () => {
  it('sorts tied event times by event ID and hides drafts', () => {
    const second = { ...first, eventId: 'event-b' };
    expect(eventPage([second, first, { ...first, eventId: 'event-c', publicationState: 'draft' }], '20').events)
      .toEqual([first, second]);
  });
  it('continues after its cursor even if the preceding item is removed', () => {
    const second = { ...first, eventId: 'event-b' };
    const { cursor } = eventPage([first, second], '1');
    expect(eventPage([second], '1', cursor)).toEqual({ events: [second], cursor: undefined });
  });
  it('rejects invalid limits and cursors', () => {
    expect(() => eventPage([], '0')).toThrow();
    expect(() => eventPage([], '10', 'broken')).toThrow();
  });
});

describe('invitation secrets', () => {
  it('returns an independent ID and secret, and stores only its digest', () => {
    const { invitation, token } = issueInvitation('band-a', 100);
    expect(invitation.invitationId).not.toBe(token);
    expect(invitation.tokenDigest).toBe(invitationDigest(token));
    expect(JSON.stringify(invitation)).not.toContain(token);
  });
  it('sets expiry exactly 24 hours after issuance', () => {
    expect(issueInvitation('band-a', 100).invitation.expiresAt).toBe(100 + 86_400_000);
  });
});
