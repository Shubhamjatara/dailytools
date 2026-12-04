import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { OAuth2Client } from 'google-auth-library';
vi.mock('server-only', () => ({}));
import { signToken } from '../src/lib/tokens';
import { startGoogleFlow, verifyGoogleFlow, SHEETS_SCOPE } from '../src/lib/google-oauth';
import { GOOGLE_FLOW_COOKIE, savedGoogleRefreshToken, saveGoogleRefreshToken } from '../src/lib/google-connection';
import { GET } from '../src/app/api/google/callback/route';
let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dailytools-google-test-'));
  vi.stubEnv('GOOGLE_TOKEN_DIRECTORY', directory);
  vi.stubEnv('JWT_SECRET', 'test-google-connection-secret-at-least-32-characters');
  vi.stubEnv('AUTH_EMAIL', 'sam@example.com');
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client.apps.googleusercontent.com');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret');
});
afterEach(() => { rmSync(join(directory, 'google-oauth.json'), { force: true }); rmdirSync(directory); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function flow() { return startGoogleFlow(await signToken({ sub: 'sam@example.com' }, 'session')); }
function callback(cookie: string, state: string, extra = 'code=test-code') {
  return new NextRequest(`http://localhost:3000/api/google/callback?state=${encodeURIComponent(state)}&${extra}`, { headers: { cookie: `${GOOGLE_FLOW_COOKIE}=${cookie}` } });
}
describe('Google authorization security', () => {
  it('requests offline Sheets access with session-bound state and PKCE', async () => {
    const started = await flow(); const url = new URL(started.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('scope')).toBe(SHEETS_SCOPE);
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/google/callback');
    const data = await verifyGoogleFlow(started.cookie, url.searchParams.get('state')!);
    expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(data.verifier).digest('base64url'));
  });
  it('rejects incorrect state, tampered cookies, and non-session JWTs', async () => {
    const started = await flow();
    await expect(verifyGoogleFlow(started.cookie, 'wrong-state')).rejects.toThrow();
    await expect(verifyGoogleFlow('invalid-cookie', 'state')).rejects.toThrow();
    await expect(startGoogleFlow(await signToken({ sub: 'sam@example.com' }, 'upload'))).rejects.toThrow();
  });
  it('rejects an expired initiating session', async () => {
    const sessionToken = await signToken({ sub: 'sam@example.com' }, 'session', '-1s');
    const cookie = await signToken({ state: 'state', verifier: 'verifier', sessionToken }, 'google-connect', '10m');
    await expect(verifyGoogleFlow(cookie, 'state')).rejects.toThrow();
  });
  it('encrypts saved refresh tokens and binds them to the configured client', () => {
    saveGoogleRefreshToken('secret-refresh-token');
    expect(readFileSync(join(directory, 'google-oauth.json'), 'utf8')).not.toContain('secret-refresh-token');
    expect(savedGoogleRefreshToken()).toBe('secret-refresh-token');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'different-client');
    expect(savedGoogleRefreshToken()).toBeUndefined();
  });
  it('can replace an old saved connection', () => {
    saveGoogleRefreshToken('old-refresh'); saveGoogleRefreshToken('new-refresh');
    expect(savedGoogleRefreshToken()).toBe('new-refresh');
  });
  it('does not exchange a code when the state check fails', async () => {
    const exchange = vi.spyOn(OAuth2Client.prototype, 'getToken');
    const response = await GET(callback('bad-cookie', 'bad-state'));
    expect(response.headers.get('location')).toContain('google=failed');
    expect(exchange).not.toHaveBeenCalled(); expect(savedGoogleRefreshToken()).toBeUndefined();
  });
  it('handles denied consent without overwriting a saved connection', async () => {
    saveGoogleRefreshToken('existing-refresh');
    const started = await flow();
    const response = await GET(callback(started.cookie, new URL(started.url).searchParams.get('state')!, 'error=access_denied'));
    expect(response.headers.get('location')).toContain('google=denied');
    expect(savedGoogleRefreshToken()).toBe('existing-refresh');
  });
  it('saves the connection on success and clears the flow cookie', async () => {
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(async () => ({ tokens: { access_token: 'access-test', refresh_token: 'refresh-test' }, res: null }));
    vi.spyOn(OAuth2Client.prototype, 'getTokenInfo').mockResolvedValue({ scopes: [SHEETS_SCOPE], expiry_date: Date.now() + 3600000, aud: 'test' });
    const started = await flow(); const response = await GET(callback(started.cookie, new URL(started.url).searchParams.get('state')!));
    expect(response.headers.get('location')).toContain('google=connected');
    expect(response.cookies.get(GOOGLE_FLOW_COOKIE)?.value).toBe('');
    expect(savedGoogleRefreshToken()).toBe('refresh-test');
  });
  it('does not save tokens without Sheets permission', async () => {
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(async () => ({ tokens: { access_token: 'access-test', refresh_token: 'refresh-test' }, res: null }));
    vi.spyOn(OAuth2Client.prototype, 'getTokenInfo').mockResolvedValue({ scopes: ['openid'], expiry_date: Date.now() + 3600000, aud: 'test' });
    const started = await flow(); const response = await GET(callback(started.cookie, new URL(started.url).searchParams.get('state')!));
    expect(response.headers.get('location')).toContain('google=failed');
    expect(savedGoogleRefreshToken()).toBeUndefined();
  });
});
