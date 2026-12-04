import { headers, type UploadRecord } from '@/lib/uploads';
export function UploadHistory({ records }: { records: UploadRecord[] }) {
  return <div className="overflow-x-auto"><table className="w-full text-left text-xs">
    <thead className="border-b text-[10px] text-muted-foreground"><tr>{headers.map(header => <th key={header} className="whitespace-nowrap px-3 pb-3 font-medium">{header}</th>)}</tr></thead>
    <tbody>{records.map((row, index) => <tr key={`${row.video_key}:${index}`} className="border-b last:border-0">
      {headers.map(header => {
        const value = row[header];
        const display = typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : header === 'created_at' && value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString() : value || '—';
        return <td key={header} className="max-w-xs px-3 py-4"><span className="block truncate" title={String(value)}>{display}</span></td>;
      })}
    </tr>)}</tbody>
  </table></div>;
}
