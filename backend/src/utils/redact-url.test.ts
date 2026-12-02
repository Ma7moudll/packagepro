import { describe, it, expect } from 'vitest';
import { redactUrl } from './redact-url';
import { signFileUrl } from '../modules/files/file-access';

describe('redactUrl', () => {
  it('removes the signature and expiry of a signed file link', () => {
    const { url } = signFileUrl('samples/p1/11111111-1111-4111-8111-111111111111.png');
    const sig = /sig=([0-9a-f]+)/.exec(url)![1];
    const out = redactUrl(url);
    expect(out).not.toContain(sig);
    expect(out).toContain('/api/files/samples/p1/');
    expect(out).toMatch(/sig=\[redacted\]/);
  });
  it('keeps other query parameters and plain paths', () => {
    expect(redactUrl('/api/orders?limit=5&sig=abc')).toBe('/api/orders?limit=5&sig=[redacted]');
    expect(redactUrl('/api/health')).toBe('/api/health');
  });
});
