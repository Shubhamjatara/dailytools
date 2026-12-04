import { NextRequest, NextResponse } from 'next/server';
import { googleOAuthClient, googleRedirectUri, SHEETS_SCOPE, verifyGoogleFlow } from '@/lib/google-oauth';
import { GOOGLE_FLOW_COOKIE, saveGoogleRefreshToken } from '@/lib/google-connection';
import { COOKIE, verifySession } from '@/lib/tokens';
import { env } from '@/lib/env';
export async function GET(request: NextRequest) {
  const destination = new URL('/studio', env('APP_URL'));
  let sessionToken: string | undefined;
  try {
    // Google's cross-site redirect does not carry our Strict session cookie.
    // The short-lived signed Lax cookie contains the initiating session, validated again here.
    const flow = await verifyGoogleFlow(request.cookies.get(GOOGLE_FLOW_COOKIE)?.value || '', request.nextUrl.searchParams.get('state') || '');
    sessionToken = flow.sessionToken;
    if (request.nextUrl.searchParams.has('error')) { destination.searchParams.set('google', 'denied'); }
    else {
      const code = request.nextUrl.searchParams.get('code');
      if (!code) throw new Error('Missing authorization code');
      const client = googleOAuthClient();
      const { tokens } = await client.getToken({ code, codeVerifier: flow.verifier, redirect_uri: googleRedirectUri() });
      if (!tokens.access_token || !tokens.refresh_token) throw new Error('Missing tokens');
      const info = await client.getTokenInfo(tokens.access_token);
      if (!info.scopes.includes(SHEETS_SCOPE)) throw new Error('Sheets permission not granted');
      saveGoogleRefreshToken(tokens.refresh_token);
      destination.searchParams.set('google', 'connected');
    }
  } catch { destination.searchParams.set('google', 'failed'); }
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.cookies.set(GOOGLE_FLOW_COOKIE, '', { path: '/', maxAge: 0 });
  if (sessionToken) {
    const session = await verifySession(sessionToken);
    if (session?.exp) response.cookies.set(COOKIE, sessionToken, { httpOnly: true, secure: destination.protocol === 'https:', sameSite: 'strict', path: '/', maxAge: Math.max(0, session.exp - Math.floor(Date.now() / 1000)) });
  }
  return response;
}
