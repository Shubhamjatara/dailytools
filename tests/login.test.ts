import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { POST } from '../src/app/api/auth/login/route';
import { verifySession } from '../src/lib/tokens';
beforeEach(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('AUTH_EMAIL', 'sam@example.com');
  vi.stubEnv('AUTH_PASSWORD', 'test-password-only');
  vi.stubEnv('JWT_SECRET', 'test-signing-secret-with-at-least-32-characters');
});
afterEach(() => vi.unstubAllEnvs());
function request(password = 'test-password-only', origin = 'http://localhost:3000') {
  return new Request(`${origin}/api/auth/login`, { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', password }) });
}
describe('login handler', () => {
  it('signs in and sets a valid HttpOnly JWT cookie', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=strict');
    expect((await verifySession(cookie.match(/dailytools_session=([^;]+)/)![1]))?.sub).toBe('sam@example.com');
  });
  it('rejects wrong passwords without setting a cookie', async () => {
    const response = await POST(request('incorrect-password'));
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('rejects requests from a different origin', async () => {
    expect((await POST(request('test-password-only', 'https://other.example.com'))).status).toBe(403);
  });
  it('identifies a placeholder password instead of returning a generic service error', async () => {
    vi.stubEnv('AUTH_PASSWORD', 'replace-with-a-long-unique-password');
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('Set AUTH_PASSWORD in .env.local');
  });
  it('identifies a placeholder JWT secret without issuing a cookie', async () => {
    vi.stubEnv('JWT_SECRET', 'replace-with-at-least-32-random-characters');
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('Set JWT_SECRET in .env.local');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
