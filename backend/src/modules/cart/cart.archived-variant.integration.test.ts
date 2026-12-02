// Real isolated Postgres + real Fastify routes + real pricingService.quoteCatalog.
// The client sends productId/variantId directly. Runs only when
// PACKAGEPRO_ARCHIVED_VARIANT_ISOLATED_DB=yes and DATABASE_URL names a local
// database called packagepro_e2e_archived_variant_<suffix>.
import {beforeAll,afterAll,beforeEach,it,expect,vi,describe} from 'vitest';
import Fastify from 'fastify';
const stubs=vi.hoisted(()=>({notify:vi.fn()}));
vi.mock('../notifications/notifications.service',()=>({notificationService:{createIfUnseen:stubs.notify}}));
import {prisma} from '../../lib/prisma';
import * as registry from '../../integrations/payments/registry';
import {jwtService} from '../auth/services/jwt.service';
import {httpErrorHandler} from '../../utils/http-error-handler';
import {cartRoutes} from './cart.routes';
import {checkoutRoutes} from '../checkout/checkout.routes';

describe.skipIf(process.env.PACKAGEPRO_ARCHIVED_VARIANT_ISOLATED_DB!=='yes')('archived variant over HTTP on real Postgres',()=>{
 const app=Fastify();let userId:string,customerId:string,cartId:string,productId:string,variantId:string,headers:any;
 const dims={length:100,width:80,height:60,unit:'mm'};
 const add=(id:string)=>app.inject({method:'POST',url:'/api/cart/items',headers,payload:{productType:'box',productId,variantId:id,quantity:50,dimensions:dims}});
 const items=()=>prisma.cartItem.findMany({where:{cartId}});
 const orders=()=>prisma.order.findMany({where:{customerId}});
 beforeAll(async()=>{
  const u=new URL(process.env.DATABASE_URL||'');
  if(!['localhost','127.0.0.1'].includes(u.hostname)||!/^\/packagepro_e2e_archived_variant_[a-z0-9]+$/.test(u.pathname))throw new Error('Isolated archived-variant database only');
  app.setErrorHandler(httpErrorHandler);await app.register(cartRoutes,{prefix:'/api'});await app.register(checkoutRoutes,{prefix:'/api'});await app.ready();
  const user=await prisma.user.create({data:{email:'archived-variant@test.invalid',passwordHash:'synthetic-unusable',role:'CUSTOMER',customer:{create:{}}},include:{customer:true}});
  userId=user.id;customerId=user.customer!.id;cartId=(await prisma.cart.create({data:{customerId,currency:'EGP'}})).id;
  headers={authorization:`Bearer ${jwtService.generateAccessToken(userId,user.email,'CUSTOMER')}`};
  const cat=await prisma.productCategory.create({data:{slug:'av-cat',name:'AV category'}});
  const sub=await prisma.productSubcategory.create({data:{categoryId:cat.id,slug:'av-sub',name:'AV sub'}});
  await prisma.material.create({data:{name:'AV kraft',code:'cardboard-kraft',unitPrice:'0.000020',currency:'EGP'}});
  await prisma.pricingRule.create({data:{productType:'box',ruleType:'margin',value:'0.3000'}});
  const p=await prisma.product.create({data:{subcategoryId:sub.id,slug:'av-product',name:'AV product',moq:1,editorDefaults:{}}});productId=p.id;
 });
 beforeEach(async()=>{
  await prisma.cartItem.deleteMany({where:{cartId}});await prisma.order.deleteMany({where:{customerId}});await prisma.productVariant.deleteMany({where:{productId}});
  variantId=(await prisma.productVariant.create({data:{productId,sku:'AV-SKU-1',dimensions:dims,isActive:false,isDefault:false}})).id;
  stubs.notify.mockResolvedValue(undefined);
 });
 afterAll(async()=>{await prisma.cartItem.deleteMany({where:{cartId}});await prisma.order.deleteMany({where:{customerId}});await prisma.productVariant.deleteMany({where:{productId}});await prisma.product.deleteMany({where:{id:productId}});await prisma.cart.deleteMany({where:{id:cartId}});await prisma.user.deleteMany({where:{id:userId}});await prisma.productSubcategory.deleteMany({where:{slug:'av-sub'}});await prisma.material.deleteMany({where:{code:'cardboard-kraft'}});await prisma.pricingRule.deleteMany({where:{productType:'box',value:'0.3000'}});await prisma.productCategory.deleteMany({where:{slug:'av-cat'}});await app.close();await prisma.$disconnect()});

 it('POST /api/cart/items with an archived variant id is rejected and creates no cart row',async()=>{
  const r=await add(variantId);
  expect(r.statusCode,r.body).toBeGreaterThanOrEqual(400);expect(r.statusCode).toBeLessThan(500);
  expect(r.body).toContain('VARIANT_UNAVAILABLE');
  expect(await items()).toHaveLength(0);
 });
 it('the same request with the variant active is not rejected for availability',async()=>{
  await prisma.productVariant.update({where:{id:variantId},data:{isActive:true}});
  const r=await add(variantId);
  expect(r.statusCode,r.body).toBe(200);
  expect(await items()).toHaveLength(1);
 });
 it('checkout of a cart line whose variant was archived afterwards is rejected and creates no order',async()=>{
  await prisma.cartItem.create({data:{cartId,quantity:50,productType:'box',productId,variantId,dimensions:dims}});
  vi.spyOn(registry,'getPaymentProvider').mockReturnValue({key:'fawry',assertCheckoutAvailable(){},createPayment:async()=>{throw new Error('provider must not be reached')},getStatus:async()=> 'pending',refund:async()=>{throw new Error('refund forbidden')}} as any);
  const r=await app.inject({method:'POST',url:'/api/checkout',headers:{...headers,'idempotency-key':'archived-variant-check-0001'},payload:{shippingAddress:{name:'Synthetic',phone:'test-only',street:'Test',city:'Cairo',postalCode:'00000',country:'EG'}}});
  expect(r.statusCode,r.body).toBeGreaterThanOrEqual(400);
  expect(r.body).toContain('VARIANT_UNAVAILABLE');
  expect(await orders()).toHaveLength(0);expect(await items()).toHaveLength(1);
 });
 it('PATCH /api/cart/items/:id quantity change on an archived line is rejected; DELETE still works',async()=>{
  const row=await prisma.cartItem.create({data:{cartId,quantity:50,productType:'box',productId,variantId,dimensions:dims}});
  const r=await app.inject({method:'PATCH',url:`/api/cart/items/${row.id}`,headers,payload:{quantity:80}});
  expect(r.statusCode,r.body).toBe(400);expect(r.body).toContain('VARIANT_UNAVAILABLE');
  expect((await prisma.cartItem.findUniqueOrThrow({where:{id:row.id}})).quantity).toBe(50);
  const d=await app.inject({method:'DELETE',url:`/api/cart/items/${row.id}`,headers});
  expect(d.statusCode,d.body).toBe(200);expect(await items()).toHaveLength(0);
 });
 it('PATCH on the same line with the variant active succeeds',async()=>{
  await prisma.productVariant.update({where:{id:variantId},data:{isActive:true}});
  const row=await prisma.cartItem.create({data:{cartId,quantity:50,productType:'box',productId,variantId,dimensions:dims}});
  const r=await app.inject({method:'PATCH',url:`/api/cart/items/${row.id}`,headers,payload:{quantity:80}});
  expect(r.statusCode,r.body).toBe(200);
  expect((await prisma.cartItem.findUniqueOrThrow({where:{id:row.id}})).quantity).toBe(80);
 });
 it('GET /api/cart still loads a cart that holds an archived variant line',async()=>{
  await prisma.cartItem.create({data:{cartId,quantity:50,productType:'box',productId,variantId,dimensions:dims}});
  const r=await app.inject({method:'GET',url:'/api/cart',headers});
  expect(r.statusCode,r.body).toBe(200);
  const line=r.json().data.items[0];
  expect(line.available).toBe(false);expect(line.totalPrice).toBeGreaterThan(0);
  await prisma.productVariant.update({where:{id:variantId},data:{isActive:true}});
  expect((await app.inject({method:'GET',url:'/api/cart',headers})).json().data.items[0].available).toBe(true);
 });
});
