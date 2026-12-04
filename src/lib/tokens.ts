import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { ConfigurationError, env } from './env';
export const COOKIE = 'dailytools_session';
function secret() {
  const value = env('JWT_SECRET');
  if (value.length < 32) throw new ConfigurationError('JWT_SECRET must contain at least 32 characters. Update .env.local and restart the application.');
  return new TextEncoder().encode(value);
}
export async function signToken(payload: JWTPayload, audience: string, expires = '8h') {
  return new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).setIssuer('dailytools').setAudience(audience).setIssuedAt().setExpirationTime(expires).sign(secret());
}
export async function verifyToken(token: string, audience: string) {
  return (await jwtVerify(token, secret(), { algorithms: ['HS256'], issuer: 'dailytools', audience })).payload;
}
export async function verifySession(token?: string) {
  if (!token) return null;
  try { const payload = await verifyToken(token, 'session'); return payload.sub === env('AUTH_EMAIL').toLowerCase() ? payload : null; } catch { return null; }
}
