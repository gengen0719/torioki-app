import { describe, expect, it, vi } from 'vitest';
import { createSessionService, createLineVerifier } from '../../src/auth.js';

const key = Buffer.alloc(32, 1).toString('base64url');

describe('LINE-authenticated app sessions', () => {
  const service = createSessionService(key);
  it('keeps a stable participant identity for the same LINE member', () => {
    expect(service.issue('line-1', 1).participantId).toBe(service.issue('line-1', 2).participantId);
  });
  it('authenticates the issued token until expiry', () => {
    const result = service.issue('line-1', 1000);
    expect(service.read(result.token, 2000)).toBe(result.participantId);
    expect(service.read(result.token, result.expiresAt)).toBeUndefined();
  });
  it('rejects absent and modified signatures', () => {
    const { token } = service.issue('line-1', 1000);
    expect(service.read(token + 'x', 2000)).toBeUndefined();
    expect(service.read('foo', 2000)).toBeUndefined();
  });
  it('submits the ID token to LINE with the configured client ID', async () => {
    const request = vi.fn(async () => Response.json({ sub: 'line-1', aud: 'test-app', iss: 'https://access.line.me', exp: 60 }));
    await expect(createLineVerifier('test-app', request)('token', 1000)).resolves.toBe('line-1');
    expect(request).toHaveBeenCalledWith('https://api.line.me/oauth2/v2.1/verify', expect.objectContaining({
      body: new URLSearchParams({ id_token: 'token', client_id: 'test-app' }),
    }));
  });
  it('rejects a wrong channel, expiry, or rejected token', async () => {
    for (const response of [
      Response.json({ sub: 'line-1', aud: 'other', iss: 'https://access.line.me', exp: 60 }),
      Response.json({ sub: 'line-1', aud: 'test-app', iss: 'https://access.line.me', exp: 1 }),
      Response.json({}, { status: 400 }),
    ]) {
      await expect(createLineVerifier('test-app', async () => response)('token', 1000)).resolves.toBeUndefined();
    }
  });
  it('surfaces a failed upstream service for HTTP 500 handling', async () => {
    await expect(createLineVerifier('test-app', async () => new Response(null, { status: 503 }))('token', 1000)).rejects.toThrow();
  });
});
