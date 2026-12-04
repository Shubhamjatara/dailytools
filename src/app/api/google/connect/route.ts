import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { authorize, errorResponse } from '@/lib/http';
import { COOKIE } from '@/lib/tokens';
import { startGoogleFlow } from '@/lib/google-oauth';
import { GOOGLE_FLOW_COOKIE } from '@/lib/google-connection';
import { env } from '@/lib/env';
export async function POST(request: Request) {
  try {
    await authorize(request);
    const flow = await startGoogleFlow((await cookies()).get(COOKIE)!.value);
    const response = NextResponse.json({ url: flow.url }, { headers: { 'Cache-Control': 'no-store' } });
    response.cookies.set(GOOGLE_FLOW_COOKIE, flow.cookie, { httpOnly: true, secure: new URL(env('APP_URL')).protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 600 });
    return response;
  } catch (error) { return errorResponse(error); }
}
