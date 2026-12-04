'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, Link2, Loader2 } from 'lucide-react';
import { Button } from './ui/button';
export function GoogleConnection() {
  const [status, setStatus] = useState<{ configured: boolean; saved: boolean }>();
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    fetch('/api/google/status', { cache: 'no-store' }).then(async response => {
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      if (active) {
        setStatus(data);
        const result = new URLSearchParams(window.location.search).get('google');
        if (result === 'denied') setError('Google permission was canceled. Connect again when you are ready.');
        if (result === 'failed') setError('Google connection failed. Check the redirect URI and grant Sheets access, then try again.');
      }
    }).catch(error => { if (active) setError(error instanceof Error ? error.message : 'Could not check Google connection'); });
    return () => { active = false; };
  }, []);
  async function connect() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/google/connect', { method: 'POST' });
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      window.location.assign(data.url);
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not connect'); setBusy(false); }
  }
  return <section className="mb-7 rounded-2xl border bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="flex items-center gap-2 font-semibold">{status?.saved ? <CheckCircle2 className="size-5 text-primary" /> : <Link2 className="size-5 text-primary" />}Google Sheets connection</h2><p className="mt-2 text-sm text-muted-foreground">{status?.saved ? 'Connection saved. Reconnect if Google access has expired or you want to choose another account.' : 'Choose your Google account and allow Sheets access. Your connection is saved automatically.'}</p></div><Button disabled={busy || !status?.configured} onClick={connect}>{busy && <Loader2 className="animate-spin" />}{status?.saved ? 'Reconnect Google' : 'Connect Google'}</Button></div>{status && !status.configured && <p className="mt-3 text-sm text-amber-800">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local, then restart the app.</p>}{error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}</section>;
}
