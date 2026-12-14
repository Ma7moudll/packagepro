import { isCustomerVisible, isPreviewOnly, canConfigure } from './product-lifecycle';
const base = { catalogPreview: false, isActive: false };
describe('product lifecycle', () => {
  it('published visible and configurable', () => { const p={...base,status:'published' as const}; expect(isCustomerVisible(p)).toBe(true); expect(canConfigure(p)).toBe(true); });
  it('draft preview visible read-only', () => { const p={status:'draft' as const,catalogPreview:true,isActive:false}; expect(isCustomerVisible(p)).toBe(true); expect(isPreviewOnly(p)).toBe(true); expect(canConfigure(p)).toBe(false); });
  it('draft without preview hidden', () => { expect(isCustomerVisible({...base,status:'draft'})).toBe(false); });
  it('ready and archived hidden', () => { expect(isCustomerVisible({...base,status:'ready_for_review'})).toBe(false); expect(isCustomerVisible({...base,status:'archived'})).toBe(false); });
});
import { assertCommerciallyAvailable } from './product-lifecycle';
describe('commercial guard', () => {
  it('rejects draft preview', () => { expect(() => assertCommerciallyAvailable({status:'draft',catalogPreview:true,isActive:true})).toThrow('PRODUCT_NOT_PUBLISHED'); });
  it('allows published', () => { expect(() => assertCommerciallyAvailable({status:'published',catalogPreview:false,isActive:true})).not.toThrow(); });
});
