import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// backend/src/lib/dieline-gen is a vendored copy of frontend/lib/dieline-gen with the ".ts" import
// suffixes removed (the backend rootDir cannot reach the frontend). This fails if the two drift.
const frontDir = path.resolve(__dirname, '../../../../frontend/lib/dieline-gen');
const strip = (s: string) => s.replace(/(from "\.\/[a-zA-Z0-9_-]+)\.ts"/g, '$1"');
describe('vendored dieline-gen matches the frontend source', () => {
  const have = fs.existsSync(frontDir);
  it.skipIf(!have)('every frontend .ts file is identical after import-suffix normalisation', () => {
    const files = fs.readdirSync(frontDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      const mine = fs.readFileSync(path.join(__dirname, f), 'utf8');
      expect(mine, f).toBe(strip(fs.readFileSync(path.join(frontDir, f), 'utf8')));
    }
  });
});
