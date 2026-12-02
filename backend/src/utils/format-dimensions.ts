/** Order item dimensions are stored as JSON {length, width, height?, unit?}. Print them as "L x W x H unit", never as raw JSON. */
export function formatDimensions(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as { length?: unknown; width?: unknown; height?: unknown; unit?: unknown };
  const nums = [d.length, d.width, d.height].filter((v): v is number | string => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))));
  if (nums.length === 0) return null;
  const unit = typeof d.unit === 'string' && d.unit.trim() ? ` ${d.unit.trim()}` : '';
  return `${nums.map((v) => Number(v)).join(' x ')}${unit}`;
}
