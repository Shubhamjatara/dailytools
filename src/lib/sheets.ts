import 'server-only';
import { ConfigurationError, env } from './env';
import { googleAccessToken } from './google-auth';
import { headers, type UploadRecord } from './uploads';
function tab() { return `'${(process.env.GOOGLE_SHEET_TAB || 'Uploads').replace(/'/g, "''")}'`; }
async function sheets(path: string, init?: RequestInit) {
  const token = await googleAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env('GOOGLE_SHEET_ID'))}/values/${path}`, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) });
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
  return { video_key: String(row[0] ?? ''), title: String(row[1] ?? ''), description: String(row[2] ?? ''), thumb_key: String(row[3] ?? ''), is_video_uploaded: flag(row[4]), status: String(row[5] ?? ''), is_s3: flag(row[6]), created_at: String(row[7] ?? '') };
}
async function sheetRows(): Promise<Cell[][]> {
  const data = await sheets(range('A1:H'));
  const rows: Cell[][] = data.values || [];
  if (!rows.length) {
    await sheets(`${range('A1:H1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [headers] }) });
    return [Array.from(headers)];
  }
  if (headers.slice(0, 7).some((h, i) => String(rows[0][i] ?? '').trim() !== h)) throw new ConfigurationError(`Sheet columns A:H must be: ${headers.join(', ')}. Existing data was not changed.`);
  if (String(rows[0][7] ?? '').trim() !== 'created_at') {
    // Extend the user's existing seven-column sheet only when column H is empty.
    if (rows.some(row => String(row[7] ?? '').trim() !== '')) throw new ConfigurationError('Column H already contains data. It must be the created_at column; existing data was not changed.');
    await sheets(`${range('H1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [['created_at']] }) });
    rows[0][7] = 'created_at';
  }
  return rows;
}
export async function readRecords(): Promise<UploadRecord[]> {
  return (await sheetRows()).slice(1).filter(row => row.some(value => String(value).trim() !== '')).map(record);
}
export async function appendRecord(value: UploadRecord) {
  await sheetRows();
  await sheets(`${range('A:H')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: [headers.map(h => value[h])] }) });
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
// Google Sheets has no unique constraints. Serialize writes within this single-instance app.
let queue: Promise<unknown> = Promise.resolve();
export function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation); queue = result.catch(() => undefined); return result;
}
