import { describe, it, expect } from 'vitest';
import { assertClientFileUrlAllowed as a } from './client-file-url';
const bad = (u: string) => { try { a(u, 'D1'); return false; } catch { return true; } };
describe('client DesignFile.fileUrl', () => {
  it('refuses local keys outside the design folder, traversal and relative URLs', () => {
    for (const u of ['/api/files/designs/D2/x.png', '/api/files/approval-snapshots/o/x.pdf', '/api/files/designs/D1/../D2/x.png', '/api/files/designs/D1/%2e%2e/D2/x.png', '/api/files/designs/D1/', '/api/files/designs/D1', '/api/files/designs/D1//x.png', '/api/files/designs/D1/%ZZ', '/other/path.png'])
      expect(bad(u)).toBe(true);
  });
  it('allows own folder and https URLs', () => {
    for (const u of ['/api/files/designs/D1/abc.png', '/api/files/designs/D1/sub/abc.png?x=1', 'https://cdn.example.com/x.png']) expect(bad(u)).toBe(false);
  });
});
