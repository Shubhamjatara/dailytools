import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { env } from './env';
import { signToken, verifySession, verifyToken } from './tokens';
export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export function googleRedirectUri() { return new URL('/api/google/callback', env('APP_URL')).href; }
export function googleOAuthClient() { return new OAuth2Client({ clientId: env('GOOGLE_CLIENT_ID'), clientSecret: env('GOOGLE_CLIENT_SECRET'), redirectUri: googleRedirectUri() }); }
export async function startGoogleFlow(sessionToken: string) {
  if (!await verifySession(sessionToken)) throw new Error('Invalid session');
  const state = randomBytes(32).toString('base64url'); const verifier = randomBytes(48).toString('base64url');
  const url = googleOAuthClient().generateAuthUrl({ scope: [SHEETS_SCOPE], access_type: 'offline', prompt: 'consent select_account', state, code_challenge_method: CodeChallengeMethod.S256, code_challenge: createHash('sha256').update(verifier).digest('base64url') });
  const cookie = await signToken({ state, verifier, sessionToken }, 'google-connect', '10m');
  return { url, cookie };
}
export async function verifyGoogleFlow(cookie: string, state: string) {
  const flow = z.object({ state: z.string(), verifier: z.string(), sessionToken: z.string() }).parse(await verifyToken(cookie, 'google-connect'));
  if (!state || flow.state !== state || !await verifySession(flow.sessionToken)) throw new Error('Invalid OAuth state or expired session');
  return flow;
}
