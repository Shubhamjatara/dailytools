import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JWT, OAuth2Client } from 'google-auth-library';
vi.mock('server-only', () => ({}));
vi.mock('../src/lib/google-connection', () => ({ savedGoogleRefreshToken: () => undefined }));
import { googleAccessToken, googleAuthClient } from '../src/lib/google-auth';

beforeEach(() => {
  for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SERVICE_ACCOUNT_EMAIL']) vi.stubEnv(name, '');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
function oauth() {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret');
  vi.stubEnv('GOOGLE_REFRESH_TOKEN', 'test-refresh');
}
describe('Google authentication modes', () => {
  it('uses OAuth even when obsolete service-account settings are present', () => {
    oauth(); vi.stubEnv('GOOGLE_PRIVATE_KEY', 'not-a-private-key');
    const client = googleAuthClient();
    expect(client).toBeInstanceOf(OAuth2Client);
    expect(client).not.toBeInstanceOf(JWT);
    expect(client.credentials.refresh_token).toBe('test-refresh');
  });
  it('requires a refresh token instead of silently falling back', () => {
    oauth(); vi.stubEnv('GOOGLE_REFRESH_TOKEN', '');
    expect(() => googleAuthClient()).toThrow('GOOGLE_REFRESH_TOKEN');
  });
  it('returns the OAuth access token to the Sheets caller', async () => {
    oauth(); vi.spyOn(OAuth2Client.prototype, 'getAccessToken').mockImplementation(async () => ({ token: 'access-for-test' }));
    expect(await googleAccessToken()).toBe('access-for-test');
  });
  it('does not expose provider secrets in authentication errors', async () => {
    oauth(); vi.spyOn(OAuth2Client.prototype, 'getAccessToken').mockRejectedValue(new Error('SECRET_PROVIDER_RESPONSE'));
    await expect(googleAccessToken()).rejects.toThrow('Google authentication failed');
    await expect(googleAccessToken()).rejects.not.toThrow('SECRET_PROVIDER_RESPONSE');
  });
  it('still supports service-account keys', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'test@example.iam.gserviceaccount.com');
    vi.stubEnv('GOOGLE_PRIVATE_KEY', privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'));
    expect(googleAuthClient()).toBeInstanceOf(JWT);
  });
  it('explains when an OAuth secret was put in the private-key field', () => {
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'client-id'); vi.stubEnv('GOOGLE_PRIVATE_KEY', 'client-secret');
    expect(() => googleAuthClient()).toThrow('GOOGLE_CLIENT_ID');
  });
});
