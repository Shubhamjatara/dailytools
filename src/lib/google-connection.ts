import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigurationError, env } from './env';

export const GOOGLE_FLOW_COOKIE = 'dailytools_google_flow';
function directory() { return process.env.GOOGLE_TOKEN_DIRECTORY || join(process.cwd(), '.data'); }
function key() { const value = env('JWT_SECRET'); if (value.length < 32) throw new ConfigurationError('JWT_SECRET must contain at least 32 characters.'); return createHash('sha256').update('dailytools-google-storage-v1:' + value).digest(); }
function binding() { return createHash('sha256').update(`${env('GOOGLE_CLIENT_ID')}\0${env('AUTH_EMAIL').toLowerCase()}`).digest('hex'); }
export function savedGoogleRefreshToken(): string | undefined {
  let raw: string;
  try { raw = readFileSync(join(directory(), 'google-oauth.json'), 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw new ConfigurationError('Cannot read the saved Google connection. Check the server data directory permissions.'); }
  try {
    const { iv, tag, ciphertext } = JSON.parse(raw);
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8'));
    if (data.binding !== binding() || typeof data.refreshToken !== 'string') return undefined;
    return data.refreshToken;
  } catch { throw new ConfigurationError('Saved Google connection cannot be decrypted. Click Connect Google again to replace it.'); }
}
export function saveGoogleRefreshToken(refreshToken: string) {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const plaintext = JSON.stringify({ binding: binding(), refreshToken });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const data = JSON.stringify({ iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') });
  mkdirSync(directory(), { recursive: true, mode: 0o700 });
  const temp = join(directory(), `google-${randomUUID()}.tmp`);
  try { writeFileSync(temp, data, { mode: 0o600, flag: 'wx' }); renameSync(temp, join(directory(), 'google-oauth.json')); }
  finally { rmSync(temp, { force: true }); }
}
