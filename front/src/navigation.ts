type Target = { kind: 'home' } | { kind: 'event'; id: string } | { kind: 'invite'; id: string; token: string };

export function launchTarget(url: URL): Target {
  const state = url.searchParams.get('liff.state');
  const target = state?.startsWith('/') ? new URL(state, url.origin) : url;
  if (target.origin !== url.origin) return { kind: 'home' };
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
