import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('../src/lib/google-auth', () => ({ googleAccessToken: async () => 'test-access' }));
import { appendRecord, deleteRecord, readRecords, updateRecord } from '../src/lib/sheets';
import { headers, type UploadRecord } from '../src/lib/uploads';
const fetchMock = vi.fn();
const draft: UploadRecord = { video_key: 'uploads/id/hash/video/test.mp4', title: '=Literal title', description: 'My description', thumb_key: 'uploads/id/hash/thumbnail/test.png', is_video_uploaded: false, status: 'UPLOADING', is_s3: false, created_at: '2026-12-03T18:00:00.000Z', instagram: false, uploaded_on_instagram: false };
const cells = (record = draft) => headers.map(h => record[h]);
const result = (values?: unknown[][]) => new Response(JSON.stringify(values ? { values } : {}), { status: 200 });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); vi.stubEnv('GOOGLE_SHEET_ID', 'test-sheet'); vi.stubEnv('GOOGLE_SHEET_TAB', 'Uploads'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('the requested sheet schema', () => {
  it('creates exactly ten headers for a blank sheet', async () => {
    fetchMock.mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    expect(await readRecords()).toEqual([]);
    expect(headers).toEqual(['video_key', 'title', 'description', 'thumb_key', 'is_video_uploaded', 'status', 'is_s3', 'created_at', 'instagram', 'uploaded_on_instagram']);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([headers]);
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('A1:J1');
  });
  it('adds created_at to an existing seven-column sheet without changing its rows', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 7), cells().slice(0, 7)])).mockResolvedValueOnce(result()).mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    expect((await readRecords())[0]).toEqual({ ...draft, created_at: '', rowNumber: 2 });
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('!H1:H2?');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['created_at'], ['']]);
  });
  it('does not overwrite existing data in column H or an incompatible old schema', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 7), [...cells().slice(0, 7), 'other-data']]));
    await expect(readRecords()).rejects.toThrow('Column H already contains data');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(result([['id', 'createdAt', 'title']]));
    await expect(readRecords()).rejects.toThrow('Sheet columns A:J must be');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('reads TRUE/FALSE strings and actual booleans without treating FALSE as true', async () => {
    fetchMock.mockResolvedValueOnce(result([headers as unknown as string[], [...cells().slice(0, 4), 'FALSE', 'READY', 'TRUE', draft.created_at], cells()]));
    const rows = await readRecords();
    expect(rows[0].is_video_uploaded).toBe(false); expect(rows[0].is_s3).toBe(true);
    expect(rows[1].is_video_uploaded).toBe(false); expect(rows[1].is_s3).toBe(false);
  });
  it('appends exactly ten RAW cells with boolean flags and a timestamp', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers)])).mockResolvedValueOnce(result());
    await appendRecord(draft);
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('A:J:append?valueInputOption=RAW');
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
  it('extends eight columns with FALSE values and preserves blank rows', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 8), cells().slice(0, 8), [], cells().slice(0, 8)]))
      .mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    const records = await readRecords();
    expect(records.map(row => row.rowNumber)).toEqual([2, 4]);
    expect(records[0]).toMatchObject({ instagram: false, uploaded_on_instagram: false });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['instagram'], [false], [''], [false]]);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).values).toEqual([['uploaded_on_instagram'], [false], [''], [false]]);
  });
  it('validates all new columns before migration writes', async () => {
    fetchMock.mockResolvedValueOnce(result([headers.slice(0, 8), [...cells().slice(0, 8), '', 'occupied']]));
    await expect(readRecords()).rejects.toThrow('Column J already contains data');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('reads and preserves existing Instagram flags', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), [...cells().slice(0, 8), 'TRUE', 'FALSE']]));
    expect((await readRecords())[0]).toMatchObject({ instagram: true, uploaded_on_instagram: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each(['Upload_on_instagram', 'upload_on_instagram'])('renames %s without changing existing row values', async oldHeader => {
    const oldHeaders = [...headers.slice(0, 9), oldHeader];
    fetchMock.mockResolvedValueOnce(result([oldHeaders, cells({ ...draft, instagram: true, uploaded_on_instagram: true }), cells()])).mockResolvedValueOnce(result());
    const rows = await readRecords();
    expect(rows[0]).toMatchObject({ instagram: true, uploaded_on_instagram: true });
    expect(rows[1]).toMatchObject({ instagram: false, uploaded_on_instagram: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decodeURIComponent(fetchMock.mock.calls[1][0])).toContain('!J1?');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).values).toEqual([['uploaded_on_instagram']]);
  });
});

describe('row deletion', () => {
  const metadata = () => new Response(JSON.stringify({ sheets: [{ properties: { title: 'Uploads', sheetId: 42 } }] }));
  it('deletes files before removing the actual row, including preceding blanks', async () => {
    const rows = [Array.from(headers), [], cells()];
    fetchMock.mockResolvedValueOnce(result(rows)).mockResolvedValueOnce(metadata()).mockResolvedValueOnce(result(rows)).mockResolvedValueOnce(result());
    const remove = vi.fn(async () => { expect(fetchMock).toHaveBeenCalledTimes(2); });
    await deleteRecord(3, draft, remove);
    expect(remove).toHaveBeenCalledWith([draft.video_key, draft.thumb_key]);
    expect(fetchMock.mock.calls[3][0]).toContain('/test-sheet:batchUpdate');
    expect(JSON.parse(fetchMock.mock.calls[3][1].body).requests).toEqual([{ deleteDimension: { range: { sheetId: 42, dimension: 'ROWS', startIndex: 2, endIndex: 3 } } }]);
  });
  it('retains the row when S3 deletion fails', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells()])).mockResolvedValueOnce(metadata());
    await expect(deleteRecord(2, draft, vi.fn().mockRejectedValue(new Error('denied')))).rejects.toThrow('row was kept');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('rejects stale selections before deleting files', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells({ ...draft, title: 'Changed' })]));
    const remove = vi.fn();
    await expect(deleteRecord(2, draft, remove)).rejects.toThrow('changed or moved');
    expect(remove).not.toHaveBeenCalled();
  });
  it('does not remove a different row if rows move during file deletion', async () => {
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells()])).mockResolvedValueOnce(metadata()).mockResolvedValueOnce(result([Array.from(headers), []]));
    await expect(deleteRecord(2, draft, vi.fn())).rejects.toThrow('changed or moved');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('rejects shared files and files outside the upload prefix', async () => {
    const remove = vi.fn();
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells(), cells()]));
    await expect(deleteRecord(2, draft, remove)).rejects.toThrow('Another row');
    const outside = { ...draft, thumb_key: 'private/other.jpg' };
    fetchMock.mockResolvedValueOnce(result([Array.from(headers), cells(outside)]));
    await expect(deleteRecord(2, outside, remove)).rejects.toThrow('outside');
    expect(remove).not.toHaveBeenCalled();
  });
  it('reports when files were deleted but the sheet write fails', async () => {
    const rows = [Array.from(headers), cells()];
    fetchMock.mockResolvedValueOnce(result(rows)).mockResolvedValueOnce(metadata()).mockResolvedValueOnce(result(rows)).mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(deleteRecord(2, draft, vi.fn())).rejects.toThrow('Files were deleted');
  });
});
