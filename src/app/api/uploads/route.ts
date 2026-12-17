import { createHash } from 'node:crypto';
import { z } from 'zod';
import { NextResponse } from 'next/server';
import { authorize, errorResponse, HttpError, jsonBody } from '@/lib/http';
import { uploadSchema, safeFilename, type UploadRecord } from '@/lib/uploads';
import { appendRecord, deleteRecord, readRecords, serialize } from '@/lib/sheets';
import { deleteObjects, signedUpload } from '@/lib/storage';
import { signToken } from '@/lib/tokens';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try { await authorize(request); return NextResponse.json({ uploads: (await serialize(readRecords)).reverse() }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
export async function DELETE(request: Request) {
  try {
    await authorize(request);
    const input = z.object({ rowNumber: z.number().int().min(2), expected: z.record(z.string(), z.unknown()) }).parse(await jsonBody(request));
    await serialize(() => deleteRecord(input.rowNumber, input.expected, deleteObjects));
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try {
    const user = await authorize(request);
    const input = uploadSchema.parse(await jsonBody(request));
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const result = await serialize(async () => {
      const records = await readRecords();
      // Retry identity is encoded in the object key; no internal tracking columns are needed.
      const prefix = `uploads/${input.id}/${fingerprint}`;
      const videoKey = `${prefix}/video/${safeFilename(input.video.name)}`;
      const thumbnailKey = `${prefix}/thumbnail/${safeFilename(input.thumbnail.name)}`;
      const matches = records.filter(row => row.video_key.startsWith(`uploads/${input.id}/`));
      if (matches.length > 1) throw new HttpError(409, 'Duplicate upload keys found in the sheet.');
      const existing = matches[0];
      if (existing && (existing.video_key !== videoKey || existing.thumb_key !== thumbnailKey || existing.title !== input.title || existing.description !== input.description)) throw new HttpError(409, 'This upload already exists with different details. Remove it and add it again.');
      if (existing?.is_s3 || existing?.is_video_uploaded) return { alreadyComplete: true };
      if (existing && !['UPLOADING', 'UPLOAD_FAILED'].includes(existing.status)) throw new HttpError(409, 'This row is managed by another workflow and cannot be overwritten.');
      const [video, thumbnail] = await Promise.all([signedUpload(videoKey, input.video.type, input.video.size), signedUpload(thumbnailKey, input.thumbnail.type, input.thumbnail.size)]);
      const ticket = await signToken({ sub: user.sub, id: input.id, videoKey, thumbnailKey, videoSize: input.video.size, thumbnailSize: input.thumbnail.size, videoType: input.video.type, thumbnailType: input.thumbnail.type }, 'upload', '8h');
      if (!existing) {
        const now = new Date().toISOString();
        const record: UploadRecord = { video_key: videoKey, title: input.title, description: input.description, thumb_key: thumbnailKey, is_video_uploaded: false, status: 'UPLOADING', is_s3: false, created_at: now, instagram: input.instagram, uploaded_on_instagram: false };
        await appendRecord(record);
      }
      return { video, thumbnail, ticket };
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
