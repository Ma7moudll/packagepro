import { describe,it,expect } from 'vitest';
import { canApprove, approvedPrice } from './rate-card';
const card={productId:'p1',materialCode:'white',status:'pending_approval' as const,createdById:'a1'};
describe('rate card',()=>{
 it('creator cannot approve',()=>expect(canApprove(card,'a1','ADMIN')).toBe(false));
 it('other admin can approve',()=>expect(canApprove(card,'a2','ADMIN')).toBe(true));
 it('non-admin cannot approve',()=>expect(canApprove(card,'a2','CUSTOMER')).toBe(false));
 it('only approved exact match prices',()=>{
   expect(approvedPrice([{...card,status:'approved'}],'p1','white')).not.toBeNull();
   expect(approvedPrice([card],'p1','white')).toBeNull();
   expect(approvedPrice([{...card,status:'approved'}],'p1','kraft')).toBeNull();
 });
});

import { canSubmit, resolveRateCardPricing } from './rate-card';
describe('rate card remediation guards', () => {
  it('approved card cannot be resubmitted; draft/rejected can', () => {
    expect(canSubmit({ status: 'approved' })).toBe(false);
    expect(canSubmit({ status: 'pending_approval' })).toBe(false);
    expect(canSubmit({ status: 'archived' })).toBe(false);
    expect(canSubmit({ status: 'draft' })).toBe(true);
    expect(canSubmit({ status: 'rejected' })).toBe(true);
  });
  it('resolve: no governing card -> none (legacy path preserved)', () => {
    expect(resolveRateCardPricing([], { productId: 'p1', materialCode: 'white', quantity: 10 }).kind).toBe('none');
  });
  it('resolve: quantity range is inclusive and exact', () => {
    const c = { ...card, status: 'approved' as const, minQuantity: 50, maxQuantity: 100 };
    expect(resolveRateCardPricing([c], { productId: 'p1', materialCode: 'white', quantity: 100 }).kind).toBe('priced');
    expect(resolveRateCardPricing([c], { productId: 'p1', materialCode: 'white', quantity: 101 }).kind).toBe('quote_required');
  });
});
