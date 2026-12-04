import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { env } from '@/lib/env';
import { COOKIE, signToken } from '@/lib/tokens';
import { checkOrigin, errorResponse, HttpError, jsonBody } from '@/lib/http';
// Single-account, single-process limiter; put a shared limiter at the proxy when scaling.
let failures = 0; let resetAt = 0;
const hash = (value: string) => createHash('sha256').update(value).digest();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (Date.now() > resetAt) { failures = 0; resetAt = Date.now() + 15 * 60_000; }
    if (failures >= 10) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
    const input = z.object({ email: z.email().max(254), password: z.string().min(1).max(1024) }).parse(await jsonBody(request));
    const emailOK = timingSafeEqual(hash(input.email.toLowerCase()), hash(env('AUTH_EMAIL').toLowerCase()));
    const passwordOK = timingSafeEqual(hash(input.password), hash(env('AUTH_PASSWORD')));
    if (!emailOK || !passwordOK) { failures++; throw new HttpError(401, 'Incorrect email or password'); }
    failures = 0;
    const token = await signToken({ sub: input.email.toLowerCase() }, 'session');
    const response = NextResponse.json({ ok: true });
    response.cookies.set(COOKIE, token, { httpOnly: true, secure: new URL(env('APP_URL')).protocol === 'https:', sameSite: 'strict', path: '/', maxAge: 8 * 3600 });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) { return errorResponse(error); }
}
