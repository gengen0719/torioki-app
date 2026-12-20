type Target =
  | { kind: 'check-in'; id: string; token: string }
  | { kind: 'manage' | 'reception'; id: string; bandId: string }
  | { kind: 'home' | 'attendee' | 'admin' }
  | { kind: 'event'; id: string } | { kind: 'invite'; id: string; token: string };

export type Mode = 'select' | 'attendee' | 'admin' | null;

export function launchTarget(url: URL): Target {
  const state = url.searchParams.get('liff.state');
  const target = state?.startsWith('/') ? new URL(state, url.origin) : url;
  if (target.origin !== url.origin) return { kind: 'home' };
  if (/^\/attendee\/?$/.test(target.pathname)) return { kind: 'attendee' };
  if (/^\/admin\/?$/.test(target.pathname)) return { kind: 'admin' };
  const venue = /^\/events\/([\w-]+)\/check-in\/?$/.exec(target.pathname);
  if (venue) return { kind: 'check-in', id: venue[1], token: target.searchParams.get('key') ?? '' };
  const staff = /^\/events\/([\w-]+)\/(manage|reception)\/([\w-]+)\/?$/.exec(target.pathname);
  if (staff) return { kind: staff[2] === 'manage' ? 'manage' : 'reception', id: staff[1], bandId: staff[3] };
  const match = /^\/(events|invitations)\/([\w-]+)\/?$/.exec(target.pathname);
  if (!match) return { kind: 'home' };
  if (match[1] === 'events') return { kind: 'event', id: match[2] };
  const token = new URLSearchParams(target.hash.slice(1)).get('token');
  return token ? { kind: 'invite', id: match[2], token } : { kind: 'home' };
}

export function resolveInitialMode(target: Target, hasManagedBands: boolean): Mode {
  switch (target.kind) {
    case 'home': return hasManagedBands ? 'select' : 'attendee';
    case 'attendee':
    case 'event': return 'attendee';
    case 'admin':
    case 'manage': return 'admin';
    case 'invite':
    case 'reception':
    case 'check-in': return null;
  }
}

export function reservationEntryUrl(value: string, liffId: string) {
  const url = new URL(value);
  return 'https://liff.line.me/' + encodeURIComponent(liffId) + url.pathname + url.search + url.hash;
}

export function venueEntryUrl(eventId: string, token: string, liffId: string) {
  const url = new URL('/events/' + eventId + '/check-in', 'https://liff.line.me');
  url.searchParams.set('key', token);
  return reservationEntryUrl(url.href, liffId);
}
