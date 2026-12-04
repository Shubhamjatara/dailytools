import { NextRequest, NextResponse } from 'next/server';
import { COOKIE, verifySession } from '@/lib/tokens';
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Callback verifies its signed OAuth state and initiating JWT session itself.
  if (path === '/login' || path === '/api/auth/login' || path === '/api/google/callback') return NextResponse.next();
  const user = await verifySession(request.cookies.get(COOKIE)?.value);
  if (!user) return path.startsWith('/api/') ? NextResponse.json({ error: 'Authentication required' }, { status: 401 }) : NextResponse.redirect(new URL('/login', request.url));
  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
