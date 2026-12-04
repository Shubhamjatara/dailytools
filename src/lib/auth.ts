import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE, verifySession } from './tokens';
export async function session() { return verifySession((await cookies()).get(COOKIE)?.value); }
export async function requirePageSession() { const user = await session(); if (!user) redirect('/login'); return user; }
