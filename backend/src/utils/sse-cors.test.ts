import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { sseCorsHeaders, corsOptions } from './cors-options';

describe('SSE CORS follows the allowlist', () => {
  it('allowed origin is echoed; foreign, missing and "*" origins get no grant', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://app.example.test';
    expect(sseCorsHeaders('https://app.example.test')['Access-Control-Allow-Origin']).toBe('https://app.example.test');
    for (const o of ['https://evil.example.test', undefined, '*', 'null'])
      expect(sseCorsHeaders(o as any)['Access-Control-Allow-Origin']).toBe(undefined);
    expect(sseCorsHeaders('https://evil.example.test')['Access-Control-Allow-Credentials']).toBe(undefined);
  });
  it('both stream handlers use it (source pin only)', () => {
    for (const f of ['../modules/notifications/notifications.controller.ts', '../modules/analytics/analytics.routes.ts']) {
      const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
      expect(src.includes('sseCorsHeaders(request.headers.origin)')).toBe(true);
      expect(src.includes("headers.origin || '*'")).toBe(false);
    }
  });
});

describe('CORS origin normalization and production policy', () => {
  const savedEnv = { NODE_ENV: process.env.NODE_ENV, FRONTEND_URL: process.env.FRONTEND_URL };
  afterEach(() => { process.env.NODE_ENV = savedEnv.NODE_ENV; process.env.FRONTEND_URL = savedEnv.FRONTEND_URL; });

  it('configured trailing slash and default port match the serialized Origin; multiple origins work', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://app.example.test/, https://www.example.test:443';
    expect(sseCorsHeaders('https://app.example.test')['Access-Control-Allow-Origin']).toBe('https://app.example.test');
    expect(sseCorsHeaders('https://www.example.test')['Access-Control-Allow-Origin']).toBe('https://www.example.test');
    expect(sseCorsHeaders('https://app.example.test:443')['Access-Control-Allow-Origin']).toBe('https://app.example.test');
  });

  it('production rejects http/localhost CORS configuration instead of silently allowing it', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'http://localhost:3001';
    expect(() => corsOptions()).toThrow(/FRONTEND_URL:/);
    process.env.FRONTEND_URL = 'https://127.0.0.1';
    expect(() => corsOptions()).toThrow(/FRONTEND_URL:/);
    delete process.env.FRONTEND_URL;
    expect(() => corsOptions()).toThrow(/FRONTEND_URL:/);
  });
});

describe('app-wide CORS options', () => {
  const savedEnv = { NODE_ENV: process.env.NODE_ENV, FRONTEND_URL: process.env.FRONTEND_URL };
  afterEach(() => { process.env.NODE_ENV = savedEnv.NODE_ENV; process.env.FRONTEND_URL = savedEnv.FRONTEND_URL; });

  const probe = (opts: any, origins: Array<string | undefined>) => {
    const origin = opts.origin as (o: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void;
    const calls: Array<[Error | null, boolean | undefined]> = [];
    for (const o of origins) origin(o, (e, a) => calls.push([e, a]));
    return calls;
  };

  it('an unlisted Origin gets no grant and no error (an error made every such request a 500)', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://app.example.test';
    const opts = corsOptions();
    expect(opts.credentials).toBe(true);
    expect(probe(opts, ['https://app.example.test', 'https://evil.example.test', '*', undefined])).toEqual([
      [null, true], [null, false], [null, false], [null, false],
    ]);
  });

  it('dev: originless requests (curl) and the local frontend pass; an unlisted browser origin does not', () => {
    process.env.NODE_ENV = 'development';
    process.env.FRONTEND_URL = 'http://localhost:3000';
    expect(probe(corsOptions(), [undefined, 'http://localhost:3000', 'http://localhost:3001', 'https://evil.example.test'])).toEqual([
      [null, true], [null, true], [null, true], [null, false],
    ]);
  });
});
