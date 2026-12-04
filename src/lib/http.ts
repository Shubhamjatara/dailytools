import 'server-only';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { session } from './auth';
import { ConfigurationError, env } from './env';
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function checkOrigin(request: Request) {
  if (request.headers.get('origin') !== new URL(env('APP_URL')).origin) throw new HttpError(403, 'Request origin rejected');
}
export async function authorize(request: Request) {
  const user = await session();
  if (!user) throw new HttpError(401, 'Your session expired. Please sign in again.');
  if (!['GET', 'HEAD'].includes(request.method)) checkOrigin(request);
  return user;
}
export async function jsonBody(request: Request) {
  const text = await request.text();
  if (text.length > 65536) throw new HttpError(413, 'Request too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
export function errorResponse(error: unknown) {
  if (error instanceof ConfigurationError) return NextResponse.json({ error: error.message }, { status: 503 });
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  // Do not log provider responses: they can contain credentials or signed URLs.
  console.error('Request failed:', error instanceof Error ? error.name : 'Unknown error');
  return NextResponse.json({ error: 'The service could not complete this request. Check server configuration and try again.' }, { status: 500 });
}
