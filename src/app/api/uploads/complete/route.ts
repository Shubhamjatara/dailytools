import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorize, errorResponse, HttpError, jsonBody } from '@/lib/http';
import { verifyToken } from '@/lib/tokens';
import { verifyObject } from '@/lib/storage';
import { readRecords, serialize, updateRecord } from '@/lib/sheets';
const claims = z.object({ sub: z.string(), id: z.uuid(), videoKey: z.string(), thumbnailKey: z.string(), videoSize: z.number(), thumbnailSize: z.number(), videoType: z.string(), thumbnailType: z.string() });
export async function POST(request: Request) {
  try {
    const user = await authorize(request);
    const input = z.object({ ticket: z.string(), failed: z.boolean().optional() }).parse(await jsonBody(request));
    let payload;
    try { payload = claims.parse(await verifyToken(input.ticket, 'upload')); } catch { throw new HttpError(401, 'Upload authorization expired. Retry the upload.'); }
    if (payload.sub !== user.sub) throw new HttpError(403, 'Upload owner mismatch');
    await serialize(async () => {
      const matches = (await readRecords()).filter(row => row.video_key === payload.videoKey);
      if (matches.length > 1) throw new HttpError(409, 'Duplicate upload keys found in the sheet.');
      const record = matches[0];
      if (!record || record.thumb_key !== payload.thumbnailKey) throw new HttpError(404, 'Upload not found');
      if (record.is_s3 || record.is_video_uploaded) return;
      if (!['UPLOADING', 'UPLOAD_FAILED'].includes(record.status)) throw new HttpError(409, 'This row is managed by another workflow and cannot be overwritten.');
      if (input.failed) { await updateRecord(payload.videoKey, 'UPLOAD_FAILED'); return; }
      try { await Promise.all([verifyObject(payload.videoKey, payload.videoSize, payload.videoType), verifyObject(payload.thumbnailKey, payload.thumbnailSize, payload.thumbnailType)]); }
      catch { throw new HttpError(409, 'Both files could not be verified in S3. Retry this upload.'); }
      await updateRecord(payload.videoKey, 'READY');
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
