import 'server-only';
import { ConfigurationError, env } from './env';
import { HttpError } from './http';
import { googleAccessToken } from './google-auth';
import { headers, type UploadRecord } from './uploads';
function tab() { return `'${(process.env.GOOGLE_SHEET_TAB || 'Uploads').replace(/'/g, "''")}'`; }
async function sheets(path: string, init?: RequestInit, resource = '/values/') {
  const token = await googleAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env('GOOGLE_SHEET_ID'))}${resource}${path}`, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (response.status === 403) throw new ConfigurationError('Google Sheets access denied. Enable the Sheets API, authorize the spreadsheets scope, and check that the connected Google account can edit this spreadsheet.');
  if (response.status === 404) throw new ConfigurationError('Spreadsheet not found or inaccessible. Check GOOGLE_SHEET_ID and the connected account access.');
  if (response.status === 400) throw new ConfigurationError('Google Sheets rejected the request. Check GOOGLE_SHEET_TAB matches an existing tab and GOOGLE_SHEET_ID contains only the spreadsheet ID.');
  if (!response.ok) throw new Error(`Sheets request failed (${response.status})`);
  return response.json();
}
const range = (cells: string) => encodeURIComponent(`${tab()}!${cells}`);
type Cell = string | number | boolean;
function flag(value: Cell | undefined) { return value === true || String(value).trim().toUpperCase() === 'TRUE'; }
function record(row: Cell[]): UploadRecord {
  return { video_key: String(row[0] ?? ''), title: String(row[1] ?? ''), description: String(row[2] ?? ''), thumb_key: String(row[3] ?? ''), is_video_uploaded: flag(row[4]), status: String(row[5] ?? ''), is_s3: flag(row[6]), created_at: String(row[7] ?? ''), instagram: flag(row[8]), uploaded_on_instagram: flag(row[9]) };
}
async function sheetRows(): Promise<Cell[][]> {
  const data = await sheets(range('A1:J'));
  const rows: Cell[][] = data.values || [];
  if (!rows.length) {
    await sheets(`${range('A1:J1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [headers] }) });
    return [Array.from(headers)];
  }
  if (headers.slice(0, 7).some((h, i) => String(rows[0][i] ?? '').trim() !== h)) throw new ConfigurationError(`Sheet columns A:J must be: ${headers.join(', ')}. Existing data was not changed.`);
  // Validate every extension before changing any headers or values.
  const additions: number[] = [];
  const renameInstagramStatus = ['Upload_on_instagram', 'upload_on_instagram'].includes(String(rows[0][9] ?? '').trim());
  for (let i = 7; i < headers.length; i++) {
    if (i === 9 && renameInstagramStatus) continue;
    if (String(rows[0][i] ?? '').trim() === headers[i]) continue;
    if (rows.some(row => String(row[i] ?? '').trim() !== '')) throw new ConfigurationError(`Column ${String.fromCharCode(65 + i)} already contains data. It must be ${headers[i]}; existing data was not changed.`);
    additions.push(i);
  }
  if (renameInstagramStatus) {
    await sheets(`${range('J1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [['uploaded_on_instagram']] }) });
    rows[0][9] = 'uploaded_on_instagram';
  }
  for (const i of additions) {
    const column = String.fromCharCode(65 + i);
    // Backfill only newly added boolean columns. Preserve existing fields.
    const values: Cell[][] = [[headers[i]], ...rows.slice(1).map(row => [i >= 8 && row.some(value => String(value).trim() !== '') ? false : ''])];
    await sheets(`${range(`${column}1:${column}${rows.length}`)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values }) });
    rows.forEach((row, index) => { row[i] = values[index][0]; });
  }
  return rows;
}
export async function readRecords(): Promise<UploadRecord[]> {
  return (await sheetRows()).slice(1).map((row, index) => ({ row, rowNumber: index + 2 })).filter(({ row }) => row.some(value => String(value).trim() !== '')).map(({ row, rowNumber }) => ({ ...record(row), rowNumber }));
}
export async function appendRecord(value: UploadRecord) {
  await sheetRows();
  await sheets(`${range('A:J')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: [headers.map(h => value[h])] }) });
}
export async function updateRecord(videoKey: string, status: 'READY' | 'UPLOAD_FAILED') {
  const rows = await sheetRows();
  const matches = rows.map((row, index) => ({ row, index })).filter(({ row, index }) => index > 0 && row[0] === videoKey);
  if (matches.length !== 1) throw new ConfigurationError('Upload video_key is missing or duplicated in the sheet. Each video_key must identify one row.');
  const { row, index } = matches[0]; const current = record(row);
  // Do not modify the YouTube flag, metadata, timestamp or completed external workflow rows.
  if (current.is_s3 || current.is_video_uploaded || !['UPLOADING', 'UPLOAD_FAILED'].includes(current.status)) return;
  await sheets(`${range(`F${index + 1}:G${index + 1}`)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [[status, status === 'READY']] }) });
}
export async function deleteRecord(rowNumber: number, expected: Record<string, unknown>, removeFiles: (keys: string[]) => Promise<void>) {
  function locate(rows: Cell[][]) {
    const row = rows[rowNumber - 1];
    const current = row && record(row);
    if (!current || headers.some(header => current[header] !== expected[header])) throw new HttpError(409, 'This row changed or moved. Refresh the uploads and try again.');
    return current;
  }
  const rows = await sheetRows();
  const current = locate(rows);
  const keys = [current.video_key, current.thumb_key].filter(Boolean);
  if (keys.some(key => !key.startsWith('uploads/'))) throw new HttpError(409, 'This row contains files outside the uploads folder and cannot be deleted here.');
  if (rows.some((row, index) => index > 0 && index !== rowNumber - 1 && [row[0], row[3]].some(key => keys.includes(String(key ?? ''))))) throw new HttpError(409, 'Another row uses these files. Resolve the shared file references before deleting.');
  const metadata = await sheets('?fields=sheets.properties', undefined, '');
  const target = metadata.sheets?.find((sheet: { properties: { title: string; sheetId: number } }) => sheet.properties.title === (process.env.GOOGLE_SHEET_TAB || 'Uploads'));
  if (!target) throw new ConfigurationError('Upload sheet tab not found.');
  try { await removeFiles(keys); }
  catch { throw new HttpError(502, 'File deletion could not finish. The row was kept; retry Delete to finish cleanup.'); }
  // Recheck after S3 calls so a stale row position cannot delete a different record.
  locate(await sheetRows());
  try {
    await sheets(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: target.properties.sheetId, dimension: 'ROWS', startIndex: rowNumber - 1, endIndex: rowNumber } } }] }) }, '');
  } catch { throw new HttpError(502, 'Files were deleted, but row removal could not be confirmed. Refresh and retry if the row remains.'); }
}
// Google Sheets has no unique constraints. Serialize writes within this single-instance app.
let queue: Promise<unknown> = Promise.resolve();
export function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation); queue = result.catch(() => undefined); return result;
}
