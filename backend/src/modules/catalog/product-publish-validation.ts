export type ProductLifecycleStatus = 'draft' | 'ready_for_review' | 'published' | 'archived';
export interface PublishCandidate {
  name?: string | null; subcategoryId?: string | null; moq?: number | null;
  customisable?: boolean | null;
  minDimensions?: { length: number; width: number; height: number } | null;
  maxDimensions?: { length: number; width: number; height: number } | null;
}
export function validatePublish(p: PublishCandidate): { ok: boolean; incomplete: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!p.name) errors.push('name_required');
  if (!p.subcategoryId) errors.push('category_required');
  if (!p.moq || p.moq <= 0) errors.push('moq_required');
  if (p.customisable) {
    if (!p.minDimensions || !p.maxDimensions) errors.push('dimensions_required');
    else if (['length','width','height'].some((k) => (p.minDimensions as any)[k] > (p.maxDimensions as any)[k])) errors.push('dimensions_invalid');
  }
  return { ok: errors.length === 0, incomplete: errors.length > 0, errors };
}
