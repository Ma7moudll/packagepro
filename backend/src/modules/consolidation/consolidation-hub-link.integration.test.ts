import {beforeAll,afterAll,beforeEach,describe,it,expect} from 'vitest';
import Fastify from 'fastify';
import {prisma} from '../../lib/prisma';
import {consolidationService as service,consolidationLinkService as links} from './consolidation.service';
import {consolidationRoutes} from './consolidation.routes';
import {httpErrorHandler} from '../../utils/http-error-handler';
import {jwtService} from '../auth/services/jwt.service';

// Fix 4: order-to-hub link. Real Postgres only (disposable local DB, same guard as the other consolidation suites).
describe.skipIf(process.env.PACKAGEPRO_CONSOLIDATION_DB!=='yes')('consolidation order-hub link (Fix 4)',()=>{
 let admin:any,cust:any,planA:any,recvA:any,planB:any,recvB:any,both:any,vendorUser:any,ghostId='ghost-user-id';
 let order:any,item:any,po:any,allocations:any[],seq=0;
 beforeAll(async()=>{
  const u=new URL(process.env.DATABASE_URL||'');
  if(!['localhost','127.0.0.1'].includes(u.hostname)||!/^\/packagepro_e2e_consolidation_[a-z0-9]+$/.test(u.pathname)||process.env.NODE_ENV!=='test'||process.env.EMAIL_PROVIDER!=='test')throw Error('Fresh disposable local DB required');
  if(await prisma.user.count()||await prisma.order.count())throw Error('Empty business DB required');
 });
 afterAll(async()=>{await prisma.$disconnect();});
 const mkUser=(e:string,role:any='CUSTOMER')=>prisma.user.create({data:{email:e,passwordHash:'x',role,...(role==='CUSTOMER'?{customer:{create:{}}}:{})},include:{customer:true}});
 const cap=(u:any,h:string,canPlan:boolean,canReceive:boolean)=>prisma.consolidationCapability.create({data:{userId:u.id,hubId:h,canPlan,canReceive}});
 async function mkOrder(status:any='in_production'){
  seq++;
  const o=await prisma.order.create({data:{customerId:cust.customer.id,orderNumber:'QA-HL-'+seq,status,subtotal:100,tax:14,shippingCost:0,total:114,currency:'EGP',shippingAddress:{s:true},shippingName:'S',shippingPhone:'s'}});
  const it=await prisma.orderItem.create({data:{orderId:o.id,productType:'box',quantity:100,dimensions:{length:1},unitPrice:1,totalPrice:100}});
  const p=await prisma.purchaseOrder.create({data:{orderId:o.id,vendorId:(await prisma.vendor.findFirstOrThrow()).id,poNumber:'QA-HL-PO-'+seq,status:'confirmed',productType:'box',vendorCost:50}});
  return {o,it,p,alloc:[{id:'part-a',orderItemId:it.id,poId:p.id,unit:'piece',required:100}]};
 }
 beforeEach(async()=>{
  await prisma.$executeRawUnsafe('TRUNCATE consolidation_confirmations, consolidation_receipt_events, audit_logs');
  await prisma.consolidationManifest.deleteMany();await prisma.consolidationHubOrder.deleteMany();await prisma.consolidationLinkQuarantine.deleteMany();await prisma.consolidationCapability.deleteMany();await prisma.consolidationHub.deleteMany();
  await prisma.shipment.deleteMany();await prisma.orderItem.updateMany({data:{designId:null}});await prisma.design.deleteMany();
  await prisma.purchaseOrder.deleteMany();await prisma.orderItem.deleteMany();await prisma.order.deleteMany();await prisma.vendor.deleteMany();await prisma.customer.deleteMany();await prisma.user.deleteMany();
  admin=await mkUser('admin@t.invalid','ADMIN');cust=await mkUser('cust@t.invalid');
  planA=await mkUser('planA@t.invalid');recvA=await mkUser('recvA@t.invalid');planB=await mkUser('planB@t.invalid');recvB=await mkUser('recvB@t.invalid');both=await mkUser('both@t.invalid');
  vendorUser=await prisma.user.create({data:{email:'v@t.invalid',passwordHash:'x',role:'VENDOR',vendor:{create:{companyName:'F',address:'a',city:'c',country:'EG'}}}});
  await prisma.consolidationHub.create({data:{id:'hub-a',enabled:true}});await prisma.consolidationHub.create({data:{id:'hub-b',enabled:true}});
  await cap(planA,'hub-a',true,false);await cap(recvA,'hub-a',false,true);await cap(planB,'hub-b',true,false);await cap(recvB,'hub-b',false,true);
  await cap(both,'hub-a',true,true);await cap(both,'hub-b',true,true);
  const m=await mkOrder();order=m.o;item=m.it;po=m.p;allocations=m.alloc;
 });
 const link=(hub='hub-b',o=order.id)=>links.link(admin.id,o,hub,'test link');
 const plan=(u:any,hub:string,o=order.id,rev=0)=>service.plan(o,u.id,hub,rev,allocations);
 // Observable state: counts plus row content, so "no side effects" is a hash comparison and not a guess.
 async function state(){
  const q=async(t:string)=>JSON.stringify(await prisma.$queryRawUnsafe(`SELECT * FROM ${t} ORDER BY 1`));
  const out:Record<string,string>={};
  for(const t of ['consolidation_manifests','consolidation_receipt_events','consolidation_confirmations','consolidation_hub_orders','consolidation_link_quarantine','audit_logs'])out[t]=await q(t);
  return out;
 }
 const denial=async(p:Promise<any>)=>{try{await p;return null;}catch(e:any){return {status:e.statusCode,message:e.message,name:e.name};}};

 it('T1 hub A user against an order of hub B: plan, read, receipt, confirm, eligibility all get the same refusal as a nonexistent order',async()=>{
  await link('hub-b');await plan(planB,'hub-b');
  const nonexistent=await denial(service.snapshot('no-such-order',recvA.id,'hub-a'));
  expect(nonexistent).toMatchObject({status:404});
  const before=await state();
  const results=[
   await denial(plan(both,'hub-a')),await denial(service.snapshot(order.id,both.id,'hub-a')),await denial(service.snapshot(order.id,recvA.id,'hub-a')),
   await denial(service.recordReceipt(order.id,recvA.id,{manifestRevision:1,receiptRevision:0,allocationId:'part-a',eventKey:'k'.repeat(20),counts:{received:1,accepted:1,rejected:0},reason:'r'})),
   await denial(service.confirm(order.id,recvA.id,{manifestRevision:1,receiptRevision:0})),await denial(service.inspectEligibility(order.id,recvA.id)),
  ];
  for(const r of results){expect(r).toEqual(nonexistent);} // same status, same name, same message: nothing reveals the order or the hub
  expect(await state()).toEqual(before); // T6: no write of any kind
 });
 it('T2 each capability covers only its own action',async()=>{
  await link('hub-b');
  const before=await state();
  expect(await denial(plan(recvB,'hub-b'))).toMatchObject({status:404}); // canReceive alone cannot plan
  await plan(planB,'hub-b');
  const rec={manifestRevision:1,receiptRevision:0,allocationId:'part-a',eventKey:'e'.repeat(20),counts:{received:100,accepted:100,rejected:0},reason:'r'};
  expect(await denial(service.recordReceipt(order.id,planB.id,rec))).toMatchObject({status:404}); // canPlan alone cannot receive
  expect(await denial(service.confirm(order.id,planB.id,{manifestRevision:1,receiptRevision:0}))).toMatchObject({status:404});
  await expect(service.recordReceipt(order.id,recvB.id,rec)).resolves.toBeTruthy();
  expect(await prisma.consolidationManifest.count()).toBe(1); // the one legitimate plan was a real write
  expect(before.consolidation_manifests).toEqual('[]'); // and the refused one before it wrote nothing
 });
 it('T3 unlinked order: non-admin refused; admin alone cannot operate either; admin can link',async()=>{
  const before=await state();
  expect(await denial(plan(both,'hub-a'))).toMatchObject({status:404});
  expect(await denial(plan(admin,'hub-a'))).toMatchObject({status:404});
  expect(await denial(service.snapshot(order.id,both.id,'hub-b'))).toMatchObject({status:404});
  expect(await state()).toEqual(before);
  await link('hub-a');await expect(plan(planA,'hub-a')).resolves.toBeTruthy();
 });
 it('T4 the hubId in the request is never trusted: a user with capabilities in both hubs still cannot act through the wrong hub',async()=>{
  await link('hub-b');const before=await state();
  expect(await denial(plan(both,'hub-a'))).toMatchObject({status:404});
  expect(await denial(service.snapshot(order.id,both.id,'hub-a'))).toMatchObject({status:404});
  expect(await state()).toEqual(before);
  await expect(plan(both,'hub-b')).resolves.toBeTruthy();
 });
 it('T5 role comes from the DB: a non-admin cannot link or move, a deleted/unknown user gets the same refusal, a disabled hub refuses',async()=>{
  const before=await state();
  for(const u of [cust,planA,recvA,vendorUser,both]){expect(await denial(links.link(u.id,order.id,'hub-b','x'))).toMatchObject({status:403});}
  expect(await denial(links.link(ghostId,order.id,'hub-b','x'))).toMatchObject({status:403});
  expect(await state()).toEqual(before);
  await link('hub-b');
  expect(await denial(plan({id:ghostId},'hub-b'))).toMatchObject({status:404});
  await prisma.consolidationHub.update({where:{id:'hub-b'},data:{enabled:false}});
  expect(await denial(plan(planB,'hub-b'))).toMatchObject({status:404});
 });
 it('T7/T8 only admin links; duplicates and silent replace are refused; empty reason refused; move needs the current revision',async()=>{
  const created=await link('hub-a');expect(created).toMatchObject({hubId:'hub-a',revision:1,source:'ADMIN'});
  expect(await denial(link('hub-b'))).toMatchObject({status:409});expect(await denial(link('hub-a'))).toMatchObject({status:409});
  expect((await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:order.id}})).hubId).toBe('hub-a');
  expect(await denial(links.link(admin.id,order.id,'hub-b','   '))).toMatchObject({status:400});
  expect(await denial(links.link(admin.id,order.id,'no-hub','r'))).toMatchObject({status:409});
  expect(await denial(links.move(admin.id,order.id,'hub-b',5,'r',false))).toMatchObject({status:409});
  expect(await denial(links.move(admin.id,order.id,'hub-a',1,'r',false))).toMatchObject({status:409});
  expect(await denial(links.move(planA.id,order.id,'hub-b',1,'r',false))).toMatchObject({status:403});
  const moved=await links.move(admin.id,order.id,'hub-b',1,'customer asked',false);expect(moved).toMatchObject({hubId:'hub-b',revision:2});
 });
 it('T9 every link and move writes one audit row with actor, old and new hub, reason and time; a failing audit write rolls the link back',async()=>{
  await link('hub-a');await links.move(admin.id,order.id,'hub-b',1,'moving',false);
  const rows=await prisma.auditLog.findMany({where:{resource:'order:'+order.id},orderBy:{createdAt:'asc'}});
  expect(rows.map((r:any)=>({u:r.userId,d:r.details}))).toEqual([
   {u:admin.id,d:{kind:'consolidation_hub_link',oldHubId:null,newHubId:'hub-a',reason:'test link',linkRevision:1}},
   {u:admin.id,d:{kind:'consolidation_hub_link',oldHubId:'hub-a',newHubId:'hub-b',reason:'moving',linkRevision:2,manifestStale:false}}]);
  expect(rows.every((r:any)=>r.createdAt instanceof Date)).toBe(true);
  const m2=await mkOrder();
  await prisma.$executeRawUnsafe(`CREATE FUNCTION qa_fail_audit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit down'; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER qa_fail_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION qa_fail_audit()');
  try{await expect(links.link(admin.id,m2.o.id,'hub-a','r')).rejects.toThrow();expect(await prisma.consolidationHubOrder.count({where:{orderId:m2.o.id}})).toBe(0);
   await expect(links.move(admin.id,order.id,'hub-a',2,'r',false)).rejects.toThrow();expect((await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:order.id}})).hubId).toBe('hub-b');
  }finally{await prisma.$executeRawUnsafe('DROP TRIGGER qa_fail_audit ON audit_logs');await prisma.$executeRawUnsafe('DROP FUNCTION qa_fail_audit()');}
 });
 it('T10 concurrency: two parallel links, two parallel moves with one revision, and a move racing a plan',async()=>{
  const r=await Promise.allSettled([link('hub-a'),link('hub-b'),link('hub-a')]);
  expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(await prisma.consolidationHubOrder.count({where:{orderId:order.id}})).toBe(1);
  expect(await prisma.auditLog.count({where:{resource:'order:'+order.id}})).toBe(1);
  await prisma.consolidationHub.create({data:{id:'hub-c',enabled:true}});
  const cur=await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:order.id}});
  const to=['hub-a','hub-b','hub-c'].filter(h=>h!==cur.hubId);
  const mv=await Promise.allSettled([links.move(admin.id,order.id,to[0],1,'r',false),links.move(admin.id,order.id,to[1],1,'r',false)]);
  expect(mv.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  // move racing a plan at the old hub
  const m=await mkOrder();allocations=m.alloc;await link('hub-a',m.o.id);
  const race=await Promise.allSettled([links.move(admin.id,m.o.id,'hub-b',1,'r',true),plan(planA,'hub-a',m.o.id)]);
  const after=await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:m.o.id}});
  expect(after.hubId).toBe('hub-b');
  const manifest=await prisma.consolidationManifest.findUnique({where:{orderId:m.o.id}});
  if(manifest){expect(manifest.hubId).toBe('hub-a');expect((await service.snapshot(m.o.id,planB.id,'hub-b').catch(()=>null)) ).toBeNull();} // manifest from the old hub is never visible through the new one
  expect(race[0].status).toBe('fulfilled');
  expect(await denial(plan(planA,'hub-a',m.o.id))).toMatchObject({status:404}); // after the move the old hub is out
 });
 it('T11 move policy: no manifest ok; manifest needs confirmReplan and goes stale; receipts, shipments and closed orders refuse',async()=>{
  await link('hub-a');await plan(planA,'hub-a');
  expect(await denial(links.move(admin.id,order.id,'hub-b',1,'r',false))).toMatchObject({status:409});
  const stateBefore=await prisma.consolidationManifest.findUniqueOrThrow({where:{orderId:order.id}});
  await links.move(admin.id,order.id,'hub-b',1,'r',true);
  const kept=await prisma.consolidationManifest.findUniqueOrThrow({where:{orderId:order.id}});
  expect(kept.hubId).toBe('hub-a');expect(kept.revision).toBe(stateBefore.revision); // never silently re-pointed
  const snap:any=await service.snapshot(order.id,recvB.id,'hub-b');expect(snap.manifest).toBeNull();
  // T53-5: a stale manifest left by a move is indistinguishable from no manifest for the new hub
  const noManifest=await mkOrder();await link('hub-b',noManifest.o.id);
  const staleReply=await denial(service.confirm(order.id,recvB.id,{manifestRevision:1,receiptRevision:0}));
  expect(staleReply).toEqual(await denial(service.confirm(noManifest.o.id,recvB.id,{manifestRevision:1,receiptRevision:0})));
  expect(staleReply).toMatchObject({status:404});
  expect(await denial(service.inspectEligibility(order.id,recvB.id))).toEqual(await denial(service.inspectEligibility(noManifest.o.id,recvB.id)));
  expect(await denial(service.recordReceipt(order.id,recvB.id,{manifestRevision:1,receiptRevision:0,allocationId:'part-a',eventKey:'z'.repeat(20),counts:{received:1,accepted:1,rejected:0},reason:'r'}))).toEqual(await denial(service.recordReceipt(noManifest.o.id,recvB.id,{manifestRevision:1,receiptRevision:0,allocationId:'part-a',eventKey:'z'.repeat(20),counts:{received:1,accepted:1,rejected:0},reason:'r'})));
  await expect(plan(planB,'hub-b',order.id,1)).resolves.toMatchObject({hubId:'hub-b',revision:2}); // explicit replan by the new hub
  // receipts present: refused
  const r=await mkOrder();allocations=r.alloc;await link('hub-a',r.o.id);await plan(planA,'hub-a',r.o.id);
  await service.recordReceipt(r.o.id,recvA.id,{manifestRevision:1,receiptRevision:0,allocationId:'part-a',eventKey:'r'.repeat(20),counts:{received:100,accepted:100,rejected:0},reason:'r'});
  expect(await denial(links.move(admin.id,r.o.id,'hub-b',1,'r',true))).toMatchObject({status:409});
  // shipment present, and closed statuses
  const s=await mkOrder();await link('hub-a',s.o.id);
  await prisma.shipment.create({data:{orderId:s.o.id}});
  expect(await denial(links.move(admin.id,s.o.id,'hub-b',1,'r',true))).toMatchObject({status:409});
  for(const st of ['ready_to_ship','shipped','delivered','completed','cancelled']){const c=await mkOrder(st);await link('hub-a',c.o.id);expect(await denial(links.move(admin.id,c.o.id,'hub-b',1,'r',true))).toMatchObject({status:409});}
  expect((await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:r.o.id}})).hubId).toBe('hub-a');
 });
 it('T12/T13 backfill: one manifest links, different hubs quarantine, no manifest stays unlinked; re-run changes nothing',async()=>{
  const a=await mkOrder();const b=await mkOrder();const c=await mkOrder();await mkOrder(); // d: no manifest
  allocations=a.alloc;await prisma.consolidationHubOrder.create({data:{orderId:a.o.id,hubId:'hub-a',linkedBy:admin.id,reason:'tmp'}});await plan(planA,'hub-a',a.o.id);await prisma.consolidationHubOrder.deleteMany();
  allocations=c.alloc;await prisma.consolidationHubOrder.create({data:{orderId:c.o.id,hubId:'hub-b',linkedBy:admin.id,reason:'tmp'}});await plan(planB,'hub-b',c.o.id);await prisma.consolidationHubOrder.deleteMany();
  // order b gets manifests in two hubs: only possible if the unique index is removed (disposable DB, restored below)
  await prisma.$executeRawUnsafe('DROP INDEX "consolidation_manifests_orderId_key"');
  try{
   for(const h of ['hub-a','hub-b'])await prisma.consolidationManifest.create({data:{orderId:b.o.id,hubId:h,hubRevision:1,sourceHash:'x',allocations:[],createdBy:admin.id}});
   expect(await denial(links.backfill(cust.id))).toMatchObject({status:403});
   const first=await links.backfill(admin.id);
   expect(first).toEqual({linked:2,alreadyLinked:0,conflicting:1,missing:2}); // a and c linked; b quarantined; the order from beforeEach and d have no manifest
   expect(await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:a.o.id}})).toMatchObject({hubId:'hub-a',source:'BACKFILL'});
   expect(await prisma.consolidationHubOrder.findUniqueOrThrow({where:{orderId:c.o.id}})).toMatchObject({hubId:'hub-b'});
   expect(await prisma.consolidationHubOrder.count({where:{orderId:b.o.id}})).toBe(0); // no default link for the conflicting order
   expect(await prisma.consolidationLinkQuarantine.findUniqueOrThrow({where:{orderId:b.o.id}})).toMatchObject({status:'OPEN',hubIds:['hub-a','hub-b']});
   expect(await prisma.auditLog.count({where:{details:{path:['kind'],equals:'consolidation_hub_link'}}})).toBe(2);
   const snap=await state();
   const second=await links.backfill(admin.id);
   expect(second).toEqual({linked:0,alreadyLinked:2,conflicting:1,missing:2});
   expect(await state()).toEqual(snap); // idempotent: not one row changed
   // an admin resolves the quarantine by linking explicitly
   await links.link(admin.id,b.o.id,'hub-a','resolved by admin');
   expect((await prisma.consolidationLinkQuarantine.findUniqueOrThrow({where:{orderId:b.o.id}})).status).toBe('RESOLVED');
  }finally{
   await prisma.consolidationManifest.deleteMany({where:{orderId:b.o.id}});
   await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX "consolidation_manifests_orderId_key" ON "consolidation_manifests"("orderId")');
  }
 });
 it('T14 schema: unique order link, foreign keys, non-empty reason and a duplicate raw insert are enforced by the database',async()=>{
  await link('hub-a');
  const idx=await prisma.$queryRawUnsafe<any[]>(`SELECT indexdef FROM pg_indexes WHERE tablename='consolidation_hub_orders' AND indexname='consolidation_hub_orders_orderId_key'`);
  expect(idx[0].indexdef).toContain('UNIQUE');
  await expect(prisma.consolidationHubOrder.create({data:{orderId:order.id,hubId:'hub-b',linkedBy:admin.id,reason:'dup'}})).rejects.toThrow();
  await expect(prisma.consolidationHubOrder.create({data:{orderId:(await mkOrder()).o.id,hubId:'nope',linkedBy:admin.id,reason:'x'}})).rejects.toThrow();
  await expect(prisma.$executeRawUnsafe(`UPDATE consolidation_hub_orders SET reason='  '`)).rejects.toThrow();
 });
 describe('admin HTTP routes',()=>{
  const call=async(user:any,method:'POST'|'PUT',payload:any,claim?:string)=>{
   process.env.CONSOLIDATION_RECEIPTS_ENABLED='true';
   const app=Fastify({logger:false});app.setErrorHandler(httpErrorHandler);await app.register(consolidationRoutes,{prefix:'/api'});await app.ready();
   const res=await app.inject({method,url:`/api/consolidation/admin/orders/${order.id}/hub-link`,headers:{authorization:'Bearer '+jwtService.generateAccessToken(user.id,user.email,(claim??user.role) as any)},payload});
   await app.close();return res;
  };
  it('admin links (200); a non-admin and a token that only CLAIMS admin get 403 and nothing changes',async()=>{
   const before=await state();
   expect((await call(planA,'POST',{hubId:'hub-a',reason:'r'})).statusCode).toBe(403);
   expect((await call(planA,'POST',{hubId:'hub-a',reason:'r'},'ADMIN')).statusCode).toBe(403);
   expect((await call(admin,'POST',{hubId:'hub-a'})).statusCode).toBe(400); // reason required
   expect((await call(admin,'POST',{hubId:'hub-a',reason:'r',extra:1})).statusCode).toBe(400);
   expect(await state()).toEqual(before);
   const ok=await call(admin,'POST',{hubId:'hub-a',reason:'r'});expect(ok.statusCode).toBe(200);expect(JSON.parse(ok.body).data).toEqual({orderId:order.id,hubId:'hub-a',revision:1});
   expect((await call(admin,'POST',{hubId:'hub-b',reason:'r'})).statusCode).toBe(409);
   expect((await call(admin,'PUT',{hubId:'hub-b',expectedRevision:1,reason:'r'})).statusCode).toBe(200);
  });
 });
});
