import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const send = vi.hoisted(() => vi.fn());
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class { send = send; },
  DeleteObjectsCommand: class { constructor(public input: unknown) {} },
  HeadObjectCommand: class {},
}));
import { deleteObjects } from '../src/lib/storage';
beforeEach(() => { send.mockReset(); process.env.AWS_REGION = 'us-west-2'; process.env.S3_BUCKET = 'test-bucket'; });
it('deletes unique nonempty file keys from the configured bucket', async () => {
  send.mockResolvedValue({});
  await deleteObjects(['uploads/video', 'uploads/thumbnail', 'uploads/video', '']);
  expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'test-bucket', Delete: { Objects: [{ Key: 'uploads/video' }, { Key: 'uploads/thumbnail' }] } });
});
it('rejects partial failures returned in a successful S3 response', async () => {
  send.mockResolvedValue({ Errors: [{ Key: 'uploads/video', Code: 'AccessDenied' }] });
  await expect(deleteObjects(['uploads/video'])).rejects.toThrow('could not be deleted');
});
it('does not send an empty delete batch', async () => {
  await deleteObjects(['']);
  expect(send).not.toHaveBeenCalled();
});
