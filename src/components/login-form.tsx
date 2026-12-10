'use client';
import { useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
export function LoginForm() {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      window.location.assign('/');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not sign in'); setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-5"><div className="space-y-2"><label htmlFor="email" className="text-sm font-medium">Email address</label><Input id="email" name="email" type="email" autoComplete="username" placeholder="you@example.com" required maxLength={254} /></div><div className="space-y-2"><label htmlFor="password" className="text-sm font-medium">Password</label><Input id="password" name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required maxLength={1024} /></div>{error && <p role="alert" className="rounded-lg bg-red-400/10 p-3 text-sm text-red-300">{error}</p>}<Button className="w-full" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <>Sign in <ArrowRight /></>}</Button></form>;
}
