import { z } from 'zod';
export const MAX_VIDEO = 5 * 1024 ** 3;
export const MAX_THUMBNAIL = 2 * 1024 ** 2;
export const videoTypes = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska'] as const;
export const thumbnailTypes = ['image/jpeg', 'image/png'] as const;
export const uploadSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1, 'Add a title').max(100),
  description: z.string().max(5000),
  video: z.object({ name: z.string().min(1).max(255), size: z.number().int().min(1).max(MAX_VIDEO), type: z.enum(videoTypes) }),
  thumbnail: z.object({ name: z.string().min(1).max(255), size: z.number().int().min(1).max(MAX_THUMBNAIL), type: z.enum(thumbnailTypes) }),
});
export type UploadInput = z.infer<typeof uploadSchema>;
export type UploadRecord = { video_key: string; title: string; description: string; thumb_key: string; is_video_uploaded: boolean; status: string; is_s3: boolean; created_at: string };
export const headers = ['video_key', 'title', 'description', 'thumb_key', 'is_video_uploaded', 'status', 'is_s3', 'created_at'] as const;
export function safeFilename(name: string) { return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-180) || 'file'; }
