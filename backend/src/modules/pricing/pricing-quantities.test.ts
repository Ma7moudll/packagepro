import { describe, it, expect } from 'vitest';
import { parseQuantityList } from './pricing.controller';
const bad = (v: any) => { try { parseQuantityList(v); return false; } catch { return true; } };
describe('public quantities list', () => {
  it('refuses too many, NaN, negative, zero, decimals, huge, non-string', () => {
    for (const v of [Array.from({ length: 13 }, (_, i) => i + 1).join(','), '1,abc', '-5', '0', '1.5', '99999999', '', ['1'], undefined, '1,,2']) expect(bad(v)).toBe(true);
  });
  it('accepts a normal list', () => { expect(parseQuantityList('100, 250,500')).toEqual([100, 250, 500]); });
});
