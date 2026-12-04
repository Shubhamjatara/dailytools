import 'server-only';
import { createPrivateKey } from 'node:crypto';
import { JWT, OAuth2Client } from 'google-auth-library';
import { ConfigurationError, env } from './env';
import { savedGoogleRefreshToken } from './google-connection';

export function googleAuthClient() {
  // Any OAuth setting selects OAuth, so incomplete settings never silently fall back.
  if (['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'].some(name => !!process.env[name])) {
    const client = new OAuth2Client({ clientId: env('GOOGLE_CLIENT_ID'), clientSecret: env('GOOGLE_CLIENT_SECRET') });
    const refreshToken = savedGoogleRefreshToken() || process.env.GOOGLE_REFRESH_TOKEN;
    if (!refreshToken) throw new ConfigurationError('Click Connect Google in Upload Studio to authorize Sheets access, or set GOOGLE_REFRESH_TOKEN manually.');
    client.setCredentials({ refresh_token: refreshToken });
    return client;
  }
  const email = env('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  const key = env('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n');
  try { createPrivateKey(key); } catch {
    throw new ConfigurationError('GOOGLE_PRIVATE_KEY is not a valid service-account private key. To use OAuth, set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN instead.');
  }
  return new JWT({ email, key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
}

export async function googleAccessToken() {
  const client = googleAuthClient();
  try {
    const token = await client.getAccessToken();
    if (!token.token) throw new Error('Empty access token');
    return token.token;
  } catch {
    // Never expose Google's error object; it can include client secrets or tokens.
    throw new ConfigurationError('Google authentication failed. Check the server network connection and Google credentials, then click Reconnect Google in Upload Studio.');
  }
}
