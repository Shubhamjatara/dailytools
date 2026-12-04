import { NextResponse } from 'next/server';
import { authorize, errorResponse } from '@/lib/http';
import { COOKIE } from '@/lib/tokens';
import { GOOGLE_FLOW_COOKIE } from '@/lib/google-connection';
export async function POST(request: Request) {
  try { await authorize(request); const response = NextResponse.json({ ok: true }); response.cookies.set(COOKIE, '', { path: '/', maxAge: 0 }); response.cookies.set(GOOGLE_FLOW_COOKIE, '', { path: '/', maxAge: 0 }); return response; } catch (error) { return errorResponse(error); }
}
