import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({product:vi.fn(),variant:vi.fn(),options:vi.fn()}));
vi.mock('../../lib/prisma',()=>({prisma:{product:{findUnique:mocks.product},productVariant:{findUnique:mocks.variant},productOption:{findMany:mocks.options},rateCard:{findMany:async()=>[]}}}));
import {pricingService} from './pricing.service';

const product={id:'p1',slug:'p1',name:'Synthetic box',isActive:true,status:'published',catalogPreview:false,moq:1,editorDefaults:{}};
const variant=(isActive:boolean)=>({id:'v1',productId:'p1',sku:'SKU-1',isActive,materialCode:'white',sizeCode:null,dimensions:{length:10,width:10,height:10,unit:'mm'}});
const req={productId:'p1',variantId:'v1',quantity:5};
beforeEach(()=>{vi.clearAllMocks();mocks.product.mockResolvedValue(product);mocks.options.mockResolvedValue([]);});

describe('quoteCatalog and archived variants (variant id sent directly)',()=>{
 it('rejects an archived variant before any option or price work',async()=>{
  mocks.variant.mockResolvedValue(variant(false));
  await expect(pricingService.quoteCatalog(req)).rejects.toThrow(/VARIANT_UNAVAILABLE/);
 });
 it('does not reject an active variant at that check (it proceeds past it)',async()=>{
  mocks.variant.mockResolvedValue(variant(true));
  await pricingService.quoteCatalog(req).catch(()=>undefined);
  expect(mocks.variant).toHaveBeenCalled();
  const err=await pricingService.quoteCatalog(req).then(()=>null,e=>e);
  expect(String(err?.message??'')).not.toMatch(/VARIANT_UNAVAILABLE/);
 });
 it('only the explicit display flag lets an archived variant through the check',async()=>{
  mocks.variant.mockResolvedValue(variant(false));
  const err=await pricingService.quoteCatalog({...req,allowInactiveVariant:true}).then(()=>null,e=>e);
  expect(String(err?.message??'')).not.toMatch(/VARIANT_UNAVAILABLE/);
 });
 it('still rejects a variant of a different product first',async()=>{
  mocks.variant.mockResolvedValue({...variant(true),productId:'other'});
  await expect(pricingService.quoteCatalog(req)).rejects.toThrow(/does not belong/);
 });
});
