import {beforeEach,describe,expect,it,vi} from 'vitest';
// Real pricingService.quoteCatalog, mocked prisma: an order line that names an
// archived variant directly must be rejected before any order row is written.
const mocks=vi.hoisted(()=>({customer:vi.fn(),create:vi.fn(),product:vi.fn(),variant:vi.fn(),options:vi.fn(),notify:vi.fn(),design:vi.fn()}));
vi.mock('../../lib/prisma',()=>({prisma:{customer:{findUnique:mocks.customer},order:{create:mocks.create},product:{findUnique:mocks.product},productVariant:{findUnique:mocks.variant},productOption:{findMany:mocks.options},design:{findUnique:mocks.design}}}));
vi.mock('../notifications/notifications.service',()=>({notificationService:{createIfUnseen:mocks.notify}}));
import {orderService} from './order.service';

const address={name:'Synthetic order test',phone:'synthetic',street:'Test',city:'Cairo',postalCode:'00000',country:'EG'};
const line={productType:'box' as const,quantity:5,dimensions:{length:10,width:10,height:10,unit:'mm' as const},productId:'p1',variantId:'v-archived',sku:'SKU-A'};
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.customer.mockResolvedValue({id:'c'});
 mocks.product.mockResolvedValue({id:'p1',slug:'p1',name:'Synthetic box',isActive:true,status:'published',catalogPreview:false,moq:1,editorDefaults:{}});
 mocks.options.mockResolvedValue([]);
 mocks.variant.mockResolvedValue({id:'v-archived',productId:'p1',sku:'SKU-A',isActive:false,dimensions:line.dimensions});
});
describe('order creation with an archived variant id sent directly',()=>{
 it('is rejected server-side and no order row is written',async()=>{
  await expect(orderService.createOrder({customerId:'c',items:[line],shippingAddress:address})).rejects.toThrow(/VARIANT_UNAVAILABLE/);
  expect(mocks.create).not.toHaveBeenCalled();
 });
});
