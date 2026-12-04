import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('../src/lib/google-auth', () => ({ googleAccessToken: async () => 'test-access' }));
import { appendRecord, readRecords, updateRecord } from '../src/lib/sheets';
import { headers, type UploadRecord } from '../src/lib/uploads';
const fetchMock = vi.fn();
const draft: UploadRecord = { video_key: 'uploads/id/hash/video/test.mp4', title: '=Literal title', description: 'My description', thumb_key: 'uploads/id/hash/thumbnail/test.png', is_video_uploaded: false, status: 'UPLOADING', is_s3: false, created_at: '2026-12-03T18:00:00.000Z' };
const cells = (record = draft) => headers.map(h => record[h]);
const result = (values?: unknown[][]) => new Response(JSON.stringify(values ? { values } : {}), { status: 200 });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); vi.stubEnv('GOOGLE_SHEET_ID', 'test-sheet'); vi.stubEnv('GOOGLE_SHEET_TAB', 'Uploads'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('the requested sheet schema', () => {
  it('creates exactly eight headers for a blank sheet', async () => {
    fetchMock.mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    expect(await readRecords()).toEqual([]);
    expect(headers).toEqual(['video_key', 'title', 'description', 'thumb_key', 'is_video_uploaded', 'status', 'is_s3', 'created_at']);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([headers]);
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('A1:H1');
  });
  it('adds created_at to an existing seven-column sheet without changing its rows', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 7), cells().slice(0, 7)])).mockResolvedValueOnce(result());
    expect((await readRecords())[0]).toEqual({ ...draft, created_at: '' });
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('!H1?');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['created_at']]);
  });
  it('does not overwrite existing data in column H or an incompatible old schema', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 7), [...cells().slice(0, 7), 'other-data']]));
    await expect(readRecords()).rejects.toThrow('Column H already contains data');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(result([['id', 'createdAt', 'title']]));
    await expect(readRecords()).rejects.toThrow('Sheet columns A:H must be');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('reads TRUE/FALSE strings and actual booleans without treating FALSE as true', async () => {
    fetchMock.mockResolvedValueOnce(result([headers as unknown as string[], [...cells().slice(0, 4), 'FALSE', 'READY', 'TRUE', draft.created_at], cells()]));
    const rows = await readRecords();
    expect(rows[0].is_video_uploaded).toBe(false); expect(rows[0].is_s3).toBe(true);
    expect(rows[1].is_video_uploaded).toBe(false); expect(rows[1].is_s3).toBe(false);
  });
  it('appends exactly eight RAW cells with boolean flags and a timestamp', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers)])).mockResolvedValueOnce(result());
    await appendRecord(draft);
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('A:H:append?valueInputOption=RAW');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([cells()]);
  });
  it('updates only status and is_s3 at the actual row, including blank rows', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), [], cells()])).mockResolvedValueOnce(result());
    await updateRecord(draft.video_key, 'READY');
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('F3:G3');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['READY', true]]);
  });
  it('marks failures without setting the S3 flag', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells()])).mockResolvedValueOnce(result());
    await updateRecord(draft.video_key, 'UPLOAD_FAILED');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['UPLOAD_FAILED', false]]);
  });
  it('does not downgrade published rows or completed S3 uploads', async () => {
    for (const row of [{ ...draft, is_video_uploaded: true }, { ...draft, is_s3: true }, { ...draft, status: 'PUBLISHED' }]) {
      fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells(row)]));
      await updateRecord(draft.video_key, 'UPLOAD_FAILED');
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('rejects duplicate keys instead of updating an arbitrary row', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells(), cells()]));
    await expect(updateRecord(draft.video_key, 'READY')).rejects.toThrow('duplicated');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
