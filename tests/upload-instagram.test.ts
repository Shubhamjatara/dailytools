import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const { append, read } = vi.hoisted(() => ({ append: vi.fn(), read: vi.fn() }));
vi.mock('../src/lib/auth', () => ({ session: async () => ({ sub: 'user@example.com' }) }));
vi.mock('../src/lib/sheets', () => ({ appendRecord: append, readRecords: read, serialize: (operation: () => Promise<unknown>) => operation(), deleteRecord: vi.fn() }));
vi.mock('../src/lib/storage', () => ({ signedUpload: async () => ({ url: 'https://example.com', fields: {} }), deleteObjects: vi.fn() }));
vi.mock('../src/lib/tokens', () => ({ signToken: async () => 'test-ticket' }));
import { POST } from '../src/app/api/uploads/route';
const input = { id: 'b81c564c-7795-4eba-8330-d072f74483cb', title: 'My video', description: '', video: { name: 'video.mp4', type: 'video/mp4', size: 1000 }, thumbnail: { name: 'cover.jpg', type: 'image/jpeg', size: 100 } };
const request = (instagram?: boolean) => new Request('https://tools.example.com/api/uploads', { method: 'POST', headers: { origin: 'https://tools.example.com', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, instagram }) });
beforeEach(() => { vi.clearAllMocks(); read.mockResolvedValue([]); append.mockResolvedValue(undefined); vi.stubEnv('APP_URL', 'https://tools.example.com'); });
afterEach(() => vi.unstubAllEnvs());
it.each([true, false, undefined])('saves Instagram selection %s separately from unpublished status', async instagram => {
  expect((await POST(request(instagram))).status).toBe(200);
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ instagram: instagram ?? true, uploaded_on_instagram: false }));
});
it('retains the unchecked selection on retry and does not create a duplicate row', async () => {
  await POST(request(false));
  read.mockResolvedValue([append.mock.calls[0][0]]);
  expect((await POST(request(false))).status).toBe(200);
  expect(append).toHaveBeenCalledTimes(1);
  expect((await POST(request(true))).status).toBe(409);
});
