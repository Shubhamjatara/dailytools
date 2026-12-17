import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const { session, remove, deleteObjects } = vi.hoisted(() => ({ session: vi.fn(), remove: vi.fn(), deleteObjects: vi.fn() }));
vi.mock('../src/lib/auth', () => ({ session }));
vi.mock('../src/lib/sheets', () => ({ deleteRecord: remove, serialize: (operation: () => Promise<unknown>) => operation(), readRecords: vi.fn(), appendRecord: vi.fn() }));
vi.mock('../src/lib/storage', () => ({ deleteObjects, signedUpload: vi.fn() }));
import { DELETE } from '../src/app/api/uploads/route';
const request = (body: unknown = { rowNumber: 2, expected: {} }, origin = 'https://tools.example.com') => new Request('https://tools.example.com/api/uploads', { method: 'DELETE', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('APP_URL', 'https://tools.example.com');
  session.mockResolvedValue({ sub: 'user@example.com' });
  remove.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());
it('requires a signed-in session before any deletion', async () => {
  session.mockResolvedValue(null);
  expect((await DELETE(request())).status).toBe(401);
  expect(remove).not.toHaveBeenCalled();
});
it('rejects cross-origin deletion', async () => {
  expect((await DELETE(request(undefined, 'https://other.example.com'))).status).toBe(403);
  expect(remove).not.toHaveBeenCalled();
});
it('never allows the header row to be deleted', async () => {
  expect((await DELETE(request({ rowNumber: 1, expected: {} }))).status).toBe(400);
  expect(remove).not.toHaveBeenCalled();
});
it('passes validated row identity and server-side file cleanup to the deletion service', async () => {
  const expected = { video_key: 'uploads/example/video.mp4' };
  expect((await DELETE(request({ rowNumber: 3, expected }))).status).toBe(200);
  expect(remove).toHaveBeenCalledWith(3, expected, deleteObjects);
});
