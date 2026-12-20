type Target =
  | { kind: 'check-in'; id: string; token: string }
  | { kind: 'manage' | 'reception'; id: string; bandId: string }
  | { kind: 'home' } | { kind: 'event'; id: string } | { kind: 'invite'; id: string; token: string };

export function launchTarget(url: URL): Target {
  const state = url.searchParams.get('liff.state');
  const target = state?.startsWith('/') ? new URL(state, url.origin) : url;
  if (target.origin !== url.origin) return { kind: 'home' };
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

export function reservationEntryUrl(value: string, liffId: string) {
  const url = new URL(value);
  return 'https://liff.line.me/' + encodeURIComponent(liffId) + url.pathname + url.search + url.hash;
}

export function venueEntryUrl(eventId: string, token: string, liffId: string) {
  const url = new URL('/events/' + eventId + '/check-in', 'https://liff.line.me');
  url.searchParams.set('key', token);
  return reservationEntryUrl(url.href, liffId);
}
