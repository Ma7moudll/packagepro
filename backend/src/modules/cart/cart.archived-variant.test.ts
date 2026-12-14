import {beforeEach,describe,expect,it,vi} from 'vitest';
// Real pricingService.quoteCatalog, mocked prisma: the client sends productId
// and variantId directly (no design session), as an API caller would.
const mocks=vi.hoisted(()=>({deleteItem:vi.fn(),product:vi.fn(),variant:vi.fn(),options:vi.fn(),findCart:vi.fn(),createItem:vi.fn(),updateItem:vi.fn(),findDesign:vi.fn(),findCustomer:vi.fn()}));
vi.mock('../../lib/prisma',()=>({prisma:{product:{findUnique:mocks.product,findFirst:vi.fn()},productVariant:{findUnique:mocks.variant},productOption:{findMany:mocks.options},cart:{findUnique:mocks.findCart},cartItem:{create:mocks.createItem,update:mocks.updateItem,delete:mocks.deleteItem},design:{findUnique:mocks.findDesign},customer:{findUnique:mocks.findCustomer}}}));
// T81: the cart reads the effective VAT rate; this test mocks prisma without that table.
vi.mock('../settings/tax-settings.service',()=>({getEffectiveTaxRate:async()=>0}));
import {cartService} from './cart.service';

const input={productType:'box' as const,quantity:5,productId:'p1',variantId:'v-archived',dimensions:{length:10,width:10,height:10,unit:'mm' as const}};
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.product.mockResolvedValue({id:'p1',slug:'p1',name:'Synthetic box',isActive:true,status:'published',catalogPreview:false,moq:1,editorDefaults:{}});
 mocks.options.mockResolvedValue([]);
 mocks.variant.mockResolvedValue({id:'v-archived',productId:'p1',sku:'SKU-A',isActive:false,dimensions:input.dimensions});
 mocks.findCart.mockResolvedValue({id:'cart',currency:'EGP',items:[]});
});
describe('cart add with an archived variant id sent directly',()=>{
 it('is rejected server-side and no cart row is created or updated',async()=>{
  await expect(cartService.addItem('customer',input)).rejects.toThrow(/VARIANT_UNAVAILABLE/);
  expect(mocks.createItem).not.toHaveBeenCalled();expect(mocks.updateItem).not.toHaveBeenCalled();
 });
});

describe('cart view availability flag',()=>{
 it('marks a line available:false when its variant is archived, and still prices it (display flag)',async()=>{
  const quote={breakdown:{subtotal:100,tax:0,shippingEstimate:0,total:100},material:{code:'m',currency:'EGP'},variant:{id:'v-archived',sku:'SKU-A',available:false}};
  const spy=await import('../../services/pricing-engine/pricing.service');
  const q=vi.spyOn(spy.pricingService,'quoteCatalog').mockResolvedValue(quote as any);
  mocks.findCart.mockResolvedValue({id:'cart',currency:'EGP',items:[{id:'i1',productType:'box',productId:'p1',variantId:'v-archived',quantity:5,dimensions:input.dimensions,config:null,designId:null}]});
  const view:any=await cartService.getCart('customer');
  expect(q).toHaveBeenCalledWith(expect.objectContaining({allowInactiveVariant:true}));
  expect(view.items[0].available).toBe(false);expect(view.items[0].totalPrice).toBe(100);
  q.mockRestore();
 });
});

describe('cart update of an archived variant line',()=>{
 const line={id:'i1',productType:'box',productId:'p1',variantId:'v-archived',quantity:5,dimensions:input.dimensions,config:null,designId:null};
 beforeEach(()=>{mocks.findCart.mockResolvedValue({id:'cart',currency:'EGP',items:[line]});});
 it('rejects a quantity change and writes nothing',async()=>{
  await expect(cartService.updateItem('customer','i1',{quantity:9})).rejects.toThrow(/VARIANT_UNAVAILABLE/);
  expect(mocks.updateItem).not.toHaveBeenCalled();
 });
 it('still allows removing the line (quantity 0)',async()=>{
  await cartService.updateItem('customer','i1',{quantity:0}).catch(()=>undefined);
  expect(mocks.deleteItem).toHaveBeenCalledWith({where:{id:'i1'}});
 });
});
