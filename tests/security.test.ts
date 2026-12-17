import { beforeEach, describe, expect, it } from 'vitest';
import { signToken, verifySession, verifyToken } from '../src/lib/tokens';
import { MAX_VIDEO, uploadSchema } from '../src/lib/uploads';
import { ConfigurationError, env } from '../src/lib/env';
describe('login configuration', () => {
  it('rejects a template password with actionable instructions', () => {
    const original = process.env.AUTH_PASSWORD;
    try {
      process.env.AUTH_PASSWORD = 'replace-with-a-long-unique-password';
      expect(() => env('AUTH_PASSWORD')).toThrow(ConfigurationError);
      expect(() => env('AUTH_PASSWORD')).toThrow('Set AUTH_PASSWORD in .env.local');
    } finally { if (original === undefined) delete process.env.AUTH_PASSWORD; else process.env.AUTH_PASSWORD = original; }
  });
  it('rejects a placeholder or short signing secret', async () => {
    process.env.JWT_SECRET = 'replace-with-at-least-32-random-characters';
    await expect(signToken({ sub: 'sam@example.com' }, 'session')).rejects.toThrow('Set JWT_SECRET');
    process.env.JWT_SECRET = 'too-short';
    await expect(signToken({ sub: 'sam@example.com' }, 'session')).rejects.toThrow('at least 32 characters');
  });
});
beforeEach(() => { process.env.JWT_SECRET = 'testing-only-secret-that-is-long-enough-123456'; process.env.AUTH_EMAIL = 'sam@example.com'; });
describe('JWT boundaries', () => {
  it('accepts a signed session for the configured account', async () => { expect((await verifySession(await signToken({ sub: 'sam@example.com' }, 'session')))?.sub).toBe('sam@example.com'); });
  it('rejects tampering, expiration, wrong user and upload tokens used as sessions', async () => {
    expect(await verifySession('not-a-token')).toBeNull();
    expect(await verifySession(await signToken({ sub: 'sam@example.com' }, 'session', '-1s'))).toBeNull();
    expect(await verifySession(await signToken({ sub: 'other@example.com' }, 'session'))).toBeNull();
    expect(await verifySession(await signToken({ sub: 'sam@example.com' }, 'upload'))).toBeNull();
    await expect(verifyToken(await signToken({ sub: 'sam@example.com' }, 'session'), 'upload')).rejects.toThrow();
  });
  it('invalidates sessions when the secret rotates', async () => { const token = await signToken({ sub: 'sam@example.com' }, 'session'); process.env.JWT_SECRET = 'a-different-secret-at-least-32-characters'; expect(await verifySession(token)).toBeNull(); });
});
describe('upload validation', () => {
  const valid = { id: 'b81c564c-7795-4eba-8330-d072f74483cb', title: 'My video', description: '', video: { name: 'video.mp4', type: 'video/mp4', size: 1000 }, thumbnail: { name: 'cover.jpg', type: 'image/jpeg', size: 100 } };
  it('accepts a complete upload', () => { expect(uploadSchema.safeParse(valid).success).toBe(true); });
  it('defaults Instagram selection to true while preserving an unchecked selection', () => {
    expect(uploadSchema.parse(valid).instagram).toBe(true);
    expect(uploadSchema.parse({ ...valid, instagram: false }).instagram).toBe(false);
    expect(uploadSchema.safeParse({ ...valid, instagram: 'FALSE' }).success).toBe(false);
  });
  it('rejects oversized files, unsupported media, missing thumbnails and blank titles', () => {
    expect(uploadSchema.safeParse({ ...valid, video: { ...valid.video, size: MAX_VIDEO + 1 } }).success).toBe(false);
    expect(uploadSchema.safeParse({ ...valid, video: { ...valid.video, type: 'text/html' } }).success).toBe(false);
    expect(uploadSchema.safeParse({ ...valid, thumbnail: undefined }).success).toBe(false);
    expect(uploadSchema.safeParse({ ...valid, title: '  ' }).success).toBe(false);
  });
});
