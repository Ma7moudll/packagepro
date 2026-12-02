import { describe, it, expect } from 'vitest';
import { formatDimensions } from './format-dimensions';
describe('formatDimensions', () => {
  it('formats L x W x H with the stored unit', () => expect(formatDimensions({ length: 115, width: 70, height: 38, unit: 'mm' })).toBe('115 x 70 x 38 mm'));
  it('skips a missing height and a missing unit, never invents either', () => {
    expect(formatDimensions({ length: 20, width: 15 })).toBe('20 x 15');
    expect(formatDimensions({ length: '20.5', width: 15, unit: 'cm' })).toBe('20.5 x 15 cm');
  });
  it('returns null for unusable values, never raw JSON', () => {
    expect(formatDimensions(null)).toBeNull();
    expect(formatDimensions({ l: 1 })).toBeNull();
    expect(formatDimensions('x')).toBeNull();
  });
});
