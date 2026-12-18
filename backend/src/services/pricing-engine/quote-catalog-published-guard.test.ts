import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({product:vi.fn(),variant:vi.fn(),options:vi.fn()}));
vi.mock('../../lib/prisma',()=>({prisma:{product:{findUnique:mocks.product},productVariant:{findUnique:mocks.variant},productOption:{findMany:mocks.options}}}));
import {pricingService} from './pricing.service';

const base={id:'p1',slug:'p1',name:'Synthetic box',isActive:true,moq:1,editorDefaults:{}};
const req={productId:'p1',quantity:5};
beforeEach(()=>{vi.clearAllMocks();mocks.options.mockResolvedValue([]);});

describe('quoteCatalog Published guard (Phase 1B)',()=>{
 it('rejects Draft + catalogPreview before any option or price work',async()=>{
  mocks.product.mockResolvedValue({...base,status:'draft',catalogPreview:true});
  await expect(pricingService.quoteCatalog(req)).rejects.toThrow(/PRODUCT_NOT_PUBLISHED/);
  expect(mocks.options).not.toHaveBeenCalled();
 });
 it('rejects Draft without Preview, ReadyForReview and Archived',async()=>{
  for(const status of ['draft','ready_for_review','archived']){
   mocks.product.mockResolvedValue({...base,status,catalogPreview:false});
   await expect(pricingService.quoteCatalog(req)).rejects.toThrow(/PRODUCT_NOT_PUBLISHED/);
  }
 });
 it('does not reject Published at the guard (it proceeds past it)',async()=>{
  mocks.product.mockResolvedValue({...base,status:'published',catalogPreview:false});
  const err=await pricingService.quoteCatalog(req).then(()=>null,e=>e);
  expect(String(err?.message??'')).not.toMatch(/PRODUCT_NOT_PUBLISHED/);
 });
 it('published with stale isActive=false proceeds: isActive is not consulted (P0)',async()=>{
  mocks.product.mockResolvedValue({...base,isActive:false,status:'published',catalogPreview:false});
  const err=await pricingService.quoteCatalog(req).then(()=>null,e=>e);
  expect(String(err?.message??'')).not.toMatch(/PRODUCT_NOT_PUBLISHED|not available/);
 });
 it('only the explicit display flag lets a non-Published product through the guard',async()=>{
  mocks.product.mockResolvedValue({...base,status:'draft',catalogPreview:true});
  const err=await pricingService.quoteCatalog({...req,allowNonPublishedForDisplay:true}).then(()=>null,e=>e);
  expect(String(err?.message??'')).not.toMatch(/PRODUCT_NOT_PUBLISHED/);
 });
});
