import 'server-only';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { env } from './env';
export function storage() { return new S3Client({ region: env('AWS_REGION') }); }
export async function signedUpload(key: string, type: string, size: number) {
  return createPresignedPost(storage(), { Bucket: env('S3_BUCKET'), Key: key, Expires: 900, Fields: { 'Content-Type': type }, Conditions: [['eq', '$Content-Type', type], ['content-length-range', size, size]] });
}
export async function verifyObject(key: string, size: number, type: string) {
  const object = await storage().send(new HeadObjectCommand({ Bucket: env('S3_BUCKET'), Key: key }));
  if (object.ContentLength !== size || object.ContentType !== type) throw new Error('Uploaded object does not match expected file');
}
