import { ValidationError } from '../../utils/errors';
import { ERROR_REASONS } from '../../utils/error-reasons';

export type ProductStatus = 'draft'|'ready_for_review'|'published'|'archived';
export interface LifecycleProduct { status: ProductStatus; catalogPreview: boolean; isActive: boolean }
export const isCustomerVisible = (p: LifecycleProduct) => p.status === 'published' || p.catalogPreview || p.isActive;
export const isPreviewOnly = (p: LifecycleProduct) => p.status !== 'published' && (p.catalogPreview || p.isActive);
export const canConfigure = (p: LifecycleProduct) => p.status === 'published';
export const canPrice = canConfigure;
export function assertCommerciallyAvailable(p: LifecycleProduct): void {
  if (!canConfigure(p)) throw new ValidationError('PRODUCT_NOT_PUBLISHED', undefined, ERROR_REASONS.PRODUCT_UNAVAILABLE);
}
