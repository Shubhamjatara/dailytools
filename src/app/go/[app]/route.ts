import { NextResponse } from 'next/server';
import { authorize, errorResponse, HttpError } from '@/lib/http';
export async function GET(request: Request, { params }: { params: Promise<{ app: string }> }) {
  try { await authorize(request); const { app } = await params; const value = app === 'n8n' ? process.env.N8N_URL : app === 'cutroom' ? process.env.CUTROOM_URL : undefined;
    if (!value) throw new HttpError(404, 'Application URL has not been configured');
    const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'Invalid application URL');
    return NextResponse.redirect(url);
  } catch (error) { return errorResponse(error); }
}
