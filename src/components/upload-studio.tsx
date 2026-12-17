'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, CloudUpload, FileVideo, ImagePlus, Loader2, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Button } from './ui/button';
import { UploadHistory } from './upload-history';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { MAX_VIDEO, thumbnailTypes, uploadSchema, videoTypes, type UploadRecord } from '@/lib/uploads';
type Item = { id: string; file: File; thumbnail?: File; title: string; description: string; instagram: boolean; state: 'draft' | 'uploading' | 'saving' | 'ready' | 'error'; progress: number; error?: string; locked?: boolean; ticket?: string; transferred?: boolean };
type SignedPost = { url: string; fields: Record<string, string> };
const bytes = (size: number) => size >= 1024 ** 3 ? `${(size / 1024 ** 3).toFixed(2)} GB` : `${(size / 1024 ** 2).toFixed(1)} MB`;
async function api(path: string, body?: unknown) {
  const response = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Request failed'); return data;
}
function uploadFile(post: SignedPost, file: File, onProgress: (loaded: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Upload canceled')); return; }
    const xhr = new XMLHttpRequest(); const form = new FormData();
    Object.entries(post.fields).forEach(([key, value]) => form.append(key, value)); form.append('file', file);
    const abort = () => xhr.abort(); const cleanup = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.min(file.size, event.loaded / event.total * file.size)); };
    xhr.onload = () => { cleanup(); if (xhr.status >= 200 && xhr.status < 300) { onProgress(file.size); resolve(); } else reject(new Error('S3 rejected the upload. Check bucket permissions and retry.')); };
    xhr.onerror = () => { cleanup(); reject(new Error('Upload connection failed. Check your connection and S3 CORS configuration.')); };
    xhr.onabort = () => { cleanup(); reject(new Error('Upload canceled. You can retry this item.')); };
    xhr.ontimeout = () => { cleanup(); reject(new Error('Upload timed out. Please retry.')); };
    xhr.open('POST', post.url); xhr.timeout = 2 * 60 * 60 * 1000; xhr.send(form);
  });
}
function Thumbnail({ file }: { file?: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => { if (!file || !ref.current) return; const url = URL.createObjectURL(file); ref.current.src = url; return () => URL.revokeObjectURL(url); }, [file]);
  // Local blob previews are not served by the Next image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return file ? <img ref={ref} alt="Selected thumbnail preview" className="aspect-video w-full rounded-lg object-cover" /> : <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-background text-muted-foreground"><ImagePlus size={25} /><span className="text-xs">Add a thumbnail</span></div>;
}
export function UploadStudio() {
  const [items, setItems] = useState<Item[]>([]); const [records, setRecords] = useState<UploadRecord[]>([]);
  const [error, setError] = useState(''); const [historyError, setHistoryError] = useState(''); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null); const controller = useRef<AbortController | null>(null); const running = useRef(false);
  const patch = (id: string, changes: Partial<Item>) => setItems(current => current.map(item => item.id === id ? { ...item, ...changes } : item));
  const refresh = useCallback(async () => { setLoading(true); setHistoryError(''); try { setRecords((await api('/api/uploads')).uploads); } catch (e) { setHistoryError(e instanceof Error ? e.message : 'Could not load uploads'); } finally { setLoading(false); } }, []);
  useEffect(() => {
    let active = true;
    api('/api/uploads').then(data => { if (active) setRecords(data.uploads); })
      .catch(e => { if (active) setHistoryError(e instanceof Error ? e.message : 'Could not load uploads'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (running.current) event.preventDefault(); }; window.addEventListener('beforeunload', warn); return () => { window.removeEventListener('beforeunload', warn); controller.current?.abort(); }; }, []);
  function addFiles(files: FileList | File[]) {
    setError(''); const next: Item[] = []; const rejected: string[] = [];
    for (const file of Array.from(files)) {
      if (!videoTypes.includes(file.type as typeof videoTypes[number]) || file.size < 1 || file.size > MAX_VIDEO) { rejected.push(file.name); continue; }
      next.push({ id: crypto.randomUUID(), file, title: file.name.replace(/\.[^.]+$/, '').slice(0, 100), description: '', instagram: true, state: 'draft', progress: 0 });
    }
    setItems(current => [...current, ...next]); if (rejected.length) setError(`Unsupported or oversized files: ${rejected.join(', ')}. Use MP4, MOV, WebM, or MKV up to 5 GB each.`);
  }
  async function run(onlyId?: string) {
    if (running.current) return;
    const queue = items.filter(item => item.state !== 'ready' && (!onlyId || item.id === onlyId));
    if (!queue.length) return;
    for (const item of queue) {
      const check = uploadSchema.safeParse({ id: item.id, title: item.title, description: item.description, instagram: item.instagram, video: { name: item.file.name, size: item.file.size, type: item.file.type }, thumbnail: item.thumbnail && { name: item.thumbnail.name, size: item.thumbnail.size, type: item.thumbnail.type } });
      if (!check.success) { setError(`“${item.title || item.file.name}”: ${!item.thumbnail ? 'Add a thumbnail before uploading.' : check.error.issues[0].message}`); return; }
    }
    setError(''); setBusy(true); running.current = true; const abort = new AbortController(); controller.current = abort;
    try {
      for (const item of queue) {
        if (abort.signal.aborted) break;
        let ticket = item.ticket; let transferred = !!item.transferred;
        patch(item.id, { state: transferred ? 'saving' : 'uploading', error: undefined, locked: true });
        try {
          if (!transferred) {
            const thumb = item.thumbnail!;
            const result = await api('/api/uploads', { id: item.id, title: item.title, description: item.description, instagram: item.instagram, video: { name: item.file.name, type: item.file.type, size: item.file.size }, thumbnail: { name: thumb.name, type: thumb.type, size: thumb.size } });
            if (result.alreadyComplete) { patch(item.id, { state: 'ready', progress: 100 }); continue; }
            ticket = result.ticket; patch(item.id, { ticket });
            const total = item.file.size + thumb.size;
            await uploadFile(result.video, item.file, loaded => patch(item.id, { progress: Math.round(loaded / total * 100) }), abort.signal);
            await uploadFile(result.thumbnail, thumb, loaded => patch(item.id, { progress: Math.round((item.file.size + loaded) / total * 100) }), abort.signal);
            transferred = true; patch(item.id, { transferred: true, state: 'saving', progress: 100 });
          }
          await api('/api/uploads/complete', { ticket }); patch(item.id, { state: 'ready', progress: 100 });
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Upload failed';
          // An expired receipt needs fresh signing on the next retry.
          const requiresTransfer = message.includes('authorization expired') || message.includes('could not be verified');
          patch(item.id, { state: 'error', transferred: requiresTransfer ? false : transferred, error: message });
          if (ticket && !transferred) { try { await api('/api/uploads/complete', { ticket, failed: true }); } catch { /* The existing UPLOADING row remains available for recovery. */ } }
        }
      }
    } finally { running.current = false; setBusy(false); controller.current = null; void refresh(); }
  }
  const readyCount = items.filter(item => item.state === 'ready').length;
  return <div><div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Create. Prepare. Publish.</p><h1 className="mt-3 text-4xl font-semibold tracking-tight">Upload Studio</h1><p className="mt-3 text-sm text-muted-foreground">A home for your next YouTube upload. Add the files. We’ll organize the details.</p></div><span className="rounded-full border bg-card px-3 py-2 text-xs text-muted-foreground">Video workspace</span></div><div className="my-8 grid gap-4 sm:grid-cols-3">{[{ label: 'In this batch', value: String(items.length).padStart(2, '0'), sub: 'videos added' }, { label: 'Ready for your workflow', value: String(readyCount).padStart(2, '0'), sub: 'uploads completed' }, { label: 'Destination', value: 'Amazon S3', sub: 'Files in S3 · Details in Google Sheets' }].map(stat => <div key={stat.label} className="rounded-2xl border bg-card px-5 py-4"><p className="text-xs text-muted-foreground">{stat.label}</p><p className="mt-2 text-2xl font-semibold tracking-tight">{stat.value}</p><p className="mt-1 text-[11px] text-muted-foreground">{stat.sub}</p></div>)}</div><section className="rounded-2xl border bg-card p-5 md:p-7"><div className="mb-5 flex items-center justify-between"><h2 className="font-semibold">New uploads</h2><span className="text-xs text-muted-foreground">01 — Add your videos</span></div><input ref={input} type="file" multiple accept={videoTypes.join(',')} className="hidden" aria-label="Select videos" onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }} /><button type="button" onClick={() => input.current?.click()} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }} className={`flex w-full flex-col items-center rounded-xl border-2 border-dashed px-5 py-10 transition-colors ${dragging ? 'border-primary bg-primary/10' : 'border-input bg-background hover:bg-primary/10'}`}><span className="mb-4 rounded-2xl border bg-card p-3 text-primary"><CloudUpload size={26} /></span><span className="text-sm font-semibold">Drop your videos here, or <span className="text-primary underline underline-offset-4">browse files</span></span><span className="mt-2 text-xs text-muted-foreground">MP4, MOV, WebM, MKV · Up to 5 GB per video · Multiple files welcome</span></button>{error && <p role="alert" className="mt-4 rounded-lg bg-red-400/10 p-3 text-sm text-red-300">{error}</p>}{items.length > 0 && <div className="mt-7 space-y-5"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Your queue <span className="ml-2 text-muted-foreground">{items.length}</span></h3><Button variant="ghost" size="sm" onClick={() => input.current?.click()}><Plus />Add videos</Button></div>{items.map((item, index) => <article key={item.id} className="rounded-xl border p-4 md:p-5"><div className="mb-5 flex items-center gap-3"><span className="rounded-lg bg-muted p-2 text-muted-foreground"><FileVideo size={19} /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.file.name}</p><p className="mt-1 text-[11px] text-muted-foreground">{bytes(item.file.size)} · Video {index + 1}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${item.state === 'ready' ? 'bg-primary/10 text-primary' : item.state === 'error' ? 'bg-red-400/10 text-red-300' : 'bg-muted text-muted-foreground'}`}>{item.state === 'ready' ? 'Ready' : item.state === 'saving' ? 'Verifying & saving' : item.state === 'uploading' ? `${item.progress}%` : item.state === 'error' ? 'Needs attention' : 'Draft'}</span><Button variant="ghost" size="icon" disabled={busy} aria-label={`Remove ${item.file.name}`} onClick={() => setItems(current => current.filter(row => row.id !== item.id))}><Trash2 /></Button></div><div className="grid gap-5 md:grid-cols-[1fr_210px]"><div className="space-y-4"><div><label htmlFor={`title-${item.id}`} className="mb-2 flex justify-between text-xs font-medium">Video title <span className="font-normal text-muted-foreground">{item.title.length}/100</span></label><Input id={`title-${item.id}`} value={item.title} maxLength={100} disabled={item.locked} onChange={event => patch(item.id, { title: event.target.value })} /></div><div><label htmlFor={`desc-${item.id}`} className="mb-2 block text-xs font-medium">Description <span className="font-normal text-muted-foreground">· Optional</span></label><Textarea id={`desc-${item.id}`} value={item.description} maxLength={5000} disabled={item.locked} placeholder="Tell viewers what your video is about…" onChange={event => patch(item.id, { description: event.target.value })} /></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.instagram} disabled={busy || item.locked} onChange={event => patch(item.id, { instagram: event.target.checked })} className="size-4 accent-primary" />Upload to Instagram</label></div><div><label htmlFor={`thumb-${item.id}`} className="mb-2 block text-xs font-medium">Thumbnail <span className="text-muted-foreground">· Required</span></label><Thumbnail file={item.thumbnail} /><Input id={`thumb-${item.id}`} type="file" accept={thumbnailTypes.join(',')} className="mt-2 h-auto py-2 text-[10px]" disabled={item.locked} onChange={event => { const file = event.target.files?.[0]; if (!file) return; if (!thumbnailTypes.includes(file.type as typeof thumbnailTypes[number]) || file.size < 1) { setError('Choose a non-empty JPG, PNG, WebP, GIF, AVIF, or BMP image.'); event.target.value = ''; return; } patch(item.id, { thumbnail: file }); setError(''); }} /><p className="mt-2 text-[10px] leading-4 text-muted-foreground">JPG, PNG, WebP, GIF, AVIF, BMP<br />Recommended: 1280 × 720</p></div></div>{['uploading', 'saving', 'ready'].includes(item.state) && <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${item.title} upload progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.progress}><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${item.progress}%` }} /></div>}{item.error && <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-red-400/10 p-3"><p role="alert" className="flex items-center gap-2 text-xs text-red-300"><CircleAlert size={16} className="shrink-0" />{item.error}</p><Button variant="outline" size="sm" disabled={busy} onClick={() => void run(item.id)}><RefreshCw />Retry</Button></div>}{item.state === 'ready' && <p className="mt-3 flex items-center gap-2 text-xs text-primary"><Check size={14} />Files verified in S3. Details saved to Google Sheets.</p>}</article>)}<div className="flex flex-wrap items-center justify-between gap-4 border-t pt-5"><p className="text-xs text-muted-foreground">Keep this page open until your uploads finish.</p>{busy ? <Button variant="outline" onClick={() => controller.current?.abort()}><X />Cancel uploads</Button> : <Button disabled={items.length === readyCount} onClick={() => void run()}><CloudUpload />Upload {items.length - readyCount} video{items.length - readyCount !== 1 ? 's' : ''}</Button>}</div></div>}</section><section className="mt-8 rounded-2xl border bg-card p-5 md:p-7"><div className="mb-5 flex items-center justify-between"><div><h2 className="font-semibold">Recent uploads</h2><p className="mt-1 text-xs text-muted-foreground">All records from your Google Sheet.</p></div><Button variant="ghost" size="sm" disabled={loading} onClick={() => void refresh()}><RefreshCw className={loading ? 'animate-spin' : ''} />Refresh</Button></div>{loading ? <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading uploads…</p> : historyError ? <p role="alert" className="rounded-xl bg-amber-400/10 p-4 text-sm text-amber-300">{historyError}</p> : records.length === 0 ? <div className="py-10 text-center"><FileVideo className="mx-auto mb-3 text-muted-foreground" size={27} /><p className="text-sm font-medium">Your first upload belongs here.</p><p className="mt-2 text-xs text-muted-foreground">Add a video above to start your publishing workflow.</p></div> : <UploadHistory records={records} busy={busy} onDeleted={row => { setItems(current => current.filter(item => !row.video_key.startsWith(`uploads/${item.id}/`))); void refresh(); }} />}</section><p className="mt-6 text-xs leading-5 text-muted-foreground">Upload Studio prepares your files for publishing. Your n8n workflow can pick up READY rows to publish to YouTube.</p></div>;
}
