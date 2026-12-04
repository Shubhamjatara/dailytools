import { NextResponse } from 'next/server';
import { authorize, errorResponse } from '@/lib/http';
import { savedGoogleRefreshToken } from '@/lib/google-connection';
export async function GET(request: Request) {
  try {
    await authorize(request);
    const configured = !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
    let saved = false;
    try { saved = configured && !!savedGoogleRefreshToken(); } catch { /* Allow reconnection to repair unreadable credentials. */ }
    return NextResponse.json({ configured, saved: saved || !!process.env.GOOGLE_REFRESH_TOKEN }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
