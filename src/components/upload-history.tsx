'use client';
import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { headers, type UploadRecord } from '@/lib/uploads';
export function UploadHistory({ records, busy, onDeleted }: { records: UploadRecord[]; busy: boolean; onDeleted: (row: UploadRecord) => void }) {
  const [deleting, setDeleting] = useState<number | null>(null);
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function remove(row: UploadRecord) {
    if (busy || pending.current || !row.rowNumber) return;
    if (!window.confirm(`Delete "${row.title || 'Untitled upload'}"? This removes its Google Sheets row, S3 video, and thumbnail. Stop any upload or publishing workflow using these files first. This cannot be undone here.`)) return;
    pending.current = true; setDeleting(row.rowNumber); setError('');
    try {
      const response = await fetch('/api/uploads', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rowNumber: row.rowNumber, expected: row }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not delete this upload');
      onDeleted(row);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete this upload'); }
    finally { pending.current = false; setDeleting(null); }
  }
  return <div>{error && <p role="alert" className="mb-4 rounded-lg bg-red-400/10 p-3 text-sm text-red-300">{error}</p>}<div className="overflow-x-auto"><table className="w-full text-left text-xs">
    <thead className="border-b text-[10px] text-muted-foreground"><tr>{headers.map(header => <th key={header} className="whitespace-nowrap px-3 pb-3 font-medium">{header}</th>)}<th className="px-3 pb-3">Actions</th></tr></thead>
    <tbody>{records.map((row, index) => <tr key={`${row.video_key}:${index}`} className="border-b last:border-0">
      {headers.map(header => {
        const value = row[header];
        const display = typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : header === 'created_at' && value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString() : value || '—';
        return <td key={header} className="max-w-xs px-3 py-4"><span className="block truncate" title={String(value)}>{display}</span></td>;
      })}
      <td className="px-3 py-4"><Button variant="ghost" size="sm" disabled={busy || deleting !== null} aria-label={`Delete ${row.title || 'upload'}`} onClick={() => void remove(row)}><Trash2 />{deleting === row.rowNumber ? 'Deleting…' : 'Delete'}</Button></td>
    </tr>)}</tbody>
  </table></div></div>;
}
