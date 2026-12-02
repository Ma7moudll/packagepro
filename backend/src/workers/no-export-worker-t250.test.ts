import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// T250 - the placeholder design-export worker (it produced fake PNG/PDF
// download URLs and was never enqueued by any route) is deleted. Source pin.
const root = join(__dirname, '..');
describe('placeholder export worker is gone', () => {
  it('file is deleted', () => {
    expect(existsSync(join(root, 'workers/export-queue/export.worker.ts'))).toBe(false);
  });
  it('queues and bootstrap do not reference it', () => {
    for (const f of ['lib/queues.ts', 'workers/index.ts']) {
      const s = readFileSync(join(root, f), 'utf8');
      expect(s).not.toMatch(/export\.worker|exportQueue|getExportQueue|initializeExportQueue/);
    }
  });
  it('negative control: matcher catches the old wiring', () => {
    expect("import { initializeExportQueue } from '../workers/export-queue/export.worker'")
      .toMatch(/export\.worker|initializeExportQueue/);
  });
});
