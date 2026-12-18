import { ValidationError } from '../../utils/errors';
import { ERROR_REASONS } from '../../utils/error-reasons';

/**
 * Product lifecycle — the single source of commercial truth (P0 decision,
 * 2026-12-18):
 *
 * - `status` is the ONLY commercial gate. Only `published` products may be
 *   configured, priced, quoted, put in a cart or bought
 *   (assertCommerciallyAvailable). `draft`, `ready_for_review` and
 *   `archived` are never commercial, whatever any other flag says.
 * - `catalogPreview` is a separate, display-only flag: a non-published
 *   product with catalogPreview=true is visible in the catalog list and
 *   its detail/editor pages (read-only preview), but every commercial
 *   guard still rejects it as PRODUCT_NOT_PUBLISHED.
 * - `isActive` is DEPRECATED. It is never accepted as input and never
 *   consulted for visibility or pricing. It survives only as a derived,
 *   synchronised mirror — `isActive === (status === 'published' ||
 *   catalogPreview)` — written by the admin product service on every
 *   create/update/publish/unpublish so legacy readers of the column see
 *   a consistent value. New code must use status/catalogPreview.
 */
export type ProductStatus = 'draft' | 'ready_for_review' | 'published' | 'archived';

export const PRODUCT_STATUSES: readonly ProductStatus[] = [
  'draft',
  'ready_for_review',
  'published',
  'archived',
];

export interface LifecycleProduct {
  status: ProductStatus;
  catalogPreview: boolean;
  /** @deprecated Derived mirror only; never read for decisions. */
  isActive?: boolean;
}

/** The derived value the deprecated `isActive` column is synced to. */
export const derivedIsActive = (p: Pick<LifecycleProduct, 'status' | 'catalogPreview'>): boolean =>
  p.status === 'published' || p.catalogPreview;

/** Customer-visible in catalog list/detail/editor (display only). */
export const isCustomerVisible = (p: LifecycleProduct): boolean =>
  p.status === 'published' || p.catalogPreview;

/** Visible for display but not commercial: preview of an unpublished product. */
export const isPreviewOnly = (p: LifecycleProduct): boolean =>
  p.status !== 'published' && p.catalogPreview;

export const canConfigure = (p: LifecycleProduct): boolean => p.status === 'published';
export const canPrice = canConfigure;

export function assertCommerciallyAvailable(p: LifecycleProduct): void {
  if (!canConfigure(p)) {
    throw new ValidationError('PRODUCT_NOT_PUBLISHED', undefined, ERROR_REASONS.PRODUCT_UNAVAILABLE);
  }
}

/**
 * Allowed status transitions (admin PATCH / publish / unpublish).
 * Staying in the same status is always allowed (idempotent update).
 * Publishing additionally requires publish validation to pass; that check
 * lives in the admin product service, not here.
 */
export const PRODUCT_STATUS_TRANSITIONS: Record<ProductStatus, readonly ProductStatus[]> = {
  draft: ['ready_for_review', 'published', 'archived'],
  ready_for_review: ['draft', 'published', 'archived'],
  published: ['draft', 'archived'],
  archived: ['draft'],
};

export const canTransitionProductStatus = (from: ProductStatus, to: ProductStatus): boolean =>
  from === to || PRODUCT_STATUS_TRANSITIONS[from].includes(to);
