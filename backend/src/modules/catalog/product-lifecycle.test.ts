import {
  isCustomerVisible,
  isPreviewOnly,
  canConfigure,
  canPrice,
  assertCommerciallyAvailable,
  derivedIsActive,
  canTransitionProductStatus,
} from './product-lifecycle';

describe('product lifecycle (P0: status sole commercial truth)', () => {
  it('published visible and configurable', () => {
    const p = { status: 'published' as const, catalogPreview: false, isActive: false };
    expect(isCustomerVisible(p)).toBe(true);
    expect(canConfigure(p)).toBe(true);
    expect(canPrice(p)).toBe(true);
    expect(isPreviewOnly(p)).toBe(false);
  });
  it('draft preview visible read-only', () => {
    const p = { status: 'draft' as const, catalogPreview: true, isActive: false };
    expect(isCustomerVisible(p)).toBe(true);
    expect(isPreviewOnly(p)).toBe(true);
    expect(canConfigure(p)).toBe(false);
  });
  it('draft without preview hidden — even with stale isActive=true', () => {
    expect(isCustomerVisible({ status: 'draft', catalogPreview: false, isActive: true })).toBe(false);
    expect(isPreviewOnly({ status: 'draft', catalogPreview: false, isActive: true })).toBe(false);
  });
  it('ready and archived hidden without preview, whatever isActive says', () => {
    expect(isCustomerVisible({ status: 'ready_for_review', catalogPreview: false, isActive: true })).toBe(false);
    expect(isCustomerVisible({ status: 'archived', catalogPreview: false, isActive: true })).toBe(false);
  });
  it('derived isActive = published OR catalogPreview', () => {
    expect(derivedIsActive({ status: 'published', catalogPreview: false })).toBe(true);
    expect(derivedIsActive({ status: 'draft', catalogPreview: true })).toBe(true);
    expect(derivedIsActive({ status: 'ready_for_review', catalogPreview: true })).toBe(true);
    expect(derivedIsActive({ status: 'draft', catalogPreview: false })).toBe(false);
    expect(derivedIsActive({ status: 'archived', catalogPreview: false })).toBe(false);
  });
  it('status transitions', () => {
    expect(canTransitionProductStatus('draft', 'ready_for_review')).toBe(true);
    expect(canTransitionProductStatus('draft', 'published')).toBe(true);
    expect(canTransitionProductStatus('ready_for_review', 'published')).toBe(true);
    expect(canTransitionProductStatus('published', 'draft')).toBe(true);
    expect(canTransitionProductStatus('published', 'archived')).toBe(true);
    expect(canTransitionProductStatus('archived', 'draft')).toBe(true);
    expect(canTransitionProductStatus('published', 'ready_for_review')).toBe(false);
    expect(canTransitionProductStatus('archived', 'published')).toBe(false);
    expect(canTransitionProductStatus('archived', 'ready_for_review')).toBe(false);
    expect(canTransitionProductStatus('draft', 'draft')).toBe(true);
  });
});

describe('commercial guard', () => {
  it('rejects draft preview', () => {
    expect(() =>
      assertCommerciallyAvailable({ status: 'draft', catalogPreview: true, isActive: true }),
    ).toThrow('PRODUCT_NOT_PUBLISHED');
  });
  it('rejects ready/archived even with preview and isActive', () => {
    expect(() =>
      assertCommerciallyAvailable({ status: 'ready_for_review', catalogPreview: true, isActive: true }),
    ).toThrow('PRODUCT_NOT_PUBLISHED');
    expect(() =>
      assertCommerciallyAvailable({ status: 'archived', catalogPreview: true, isActive: true }),
    ).toThrow('PRODUCT_NOT_PUBLISHED');
  });
  it('allows published even when the stale isActive mirror is false', () => {
    expect(() =>
      assertCommerciallyAvailable({ status: 'published', catalogPreview: false, isActive: false }),
    ).not.toThrow();
  });
});
