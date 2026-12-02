import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ERROR_REASONS, ERROR_REASON_STATUS } from './error-reasons';
import { AppError, ConflictError, NotFoundError, ValidationError, AuthorizationError } from './errors';
import { httpErrorHandler } from './http-error-handler';

// The reasons are a public contract (an additive `reason` next to the unchanged
// `error` code). This pins: the registry is consistent, every reason is thrown
// somewhere with the status the registry says, and the handler emits it additively.

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (p.endsWith('.ts') && !p.includes('.test.') && !p.endsWith('error-reasons.ts')) out.push(p);
  }
  return out;
}

const STATUS_BY_CLASS: Record<string, number> = {
  ValidationError: 400,
  AuthorizationError: 403,
  NotFoundError: 404,
  ConflictError: 409,
};

function usages(): { reason: string; cls: string; file: string; appStatus?: number }[] {
  const found: { reason: string; cls: string; file: string; appStatus?: number }[] = [];
  for (const file of sourceFiles(join(__dirname, '..'))) {
    const s = readFileSync(file, 'utf8');
    const re = /new (\w+Error)\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      let depth = 1;
      let i = re.lastIndex;
      while (depth && i < s.length) {
        const c = s[i++];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
      }
      const body = s.slice(re.lastIndex, i - 1);
      const r = /ERROR_REASONS\.([A-Z_]+)/.exec(body);
      if (r) found.push({ reason: r[1], cls: m[1], file, appStatus: m[1] === 'AppError' ? Number(/^\s*(\d+)/.exec(body)?.[1]) : undefined });
    }
  }
  return found;
}

describe('error reasons registry', () => {
  it('keys equal values and every reason has a status', () => {
    for (const [k, v] of Object.entries(ERROR_REASONS)) {
      expect(v).toBe(k);
      expect(ERROR_REASON_STATUS[v as keyof typeof ERROR_REASON_STATUS]).toBeGreaterThanOrEqual(400);
    }
    expect(Object.keys(ERROR_REASON_STATUS).sort()).toEqual(Object.keys(ERROR_REASONS).sort());
  });

  it('every reason is thrown at least once, with the status the registry declares', () => {
    const used = usages();
    for (const k of Object.keys(ERROR_REASONS)) {
      const hits = used.filter((u) => u.reason === k);
      expect(hits.length, `reason ${k} is never thrown`).toBeGreaterThan(0);
      for (const h of hits) {
        const status = h.cls === 'AppError' ? h.appStatus : STATUS_BY_CLASS[h.cls];
        expect(status, `${k} thrown via ${h.cls}`).toBe(
          ERROR_REASON_STATUS[k as keyof typeof ERROR_REASON_STATUS],
        );
      }
    }
    for (const u of used) expect(u.reason in ERROR_REASONS, `${u.reason} not registered`).toBe(true);
  });
});

function run(error: any) {
  let status = 0;
  let body: any;
  const reply: any = {
    status(c: number) { status = c; return reply; },
    send(b: any) { body = b; return reply; },
  };
  httpErrorHandler(error, { id: 'req-1', method: 'GET', url: '/x' } as any, reply);
  return { status, body };
}

describe('error envelope', () => {
  it('adds reason next to the unchanged coarse code and message', () => {
    const { status, body } = run(new ConflictError('Cart is empty', ERROR_REASONS.CART_EMPTY));
    expect(status).toBe(409);
    expect(body).toMatchObject({ success: false, error: 'CONFLICT', message: 'Cart is empty', reason: 'CART_EMPTY' });
  });
  it('omits reason when none is set, so untagged errors are byte-identical to before', () => {
    const { body } = run(new ValidationError('x'));
    expect(body).not.toHaveProperty('reason');
    expect(body.error).toBe('VALIDATION_ERROR');
    expect(run(new NotFoundError('Cart item')).body).not.toHaveProperty('reason');
    expect(run(new AuthorizationError()).body).not.toHaveProperty('reason');
  });
  it('a 5xx never carries a reason', () => {
    const e = new AppError(500, 'boom', 'INTERNAL_SERVER_ERROR', undefined, 'CART_EMPTY');
    const { status, body } = run(e);
    expect(status).toBe(500);
    expect(body).not.toHaveProperty('reason');
    expect(body.message).toBe('Internal server error');
  });
});
