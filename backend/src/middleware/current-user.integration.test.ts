// Fix 2 and 3: role and existence come from the DB on every authenticated route.
// Routes used: POST /api/templates (requireAdmin) and GET /api/admin/checkout-attempts/:id (requireAdmin).
// authorize() has no route caller in this tree, so it cannot be probed over HTTP.
import {beforeAll,afterAll,beforeEach,describe,it,expect} from 'vitest';
import Fastify from 'fastify';
import {httpErrorHandler} from '../utils/http-error-handler';
import {prisma} from '../lib/prisma';
import {jwtService} from '../modules/auth/services/jwt.service';
import {templateRoutes} from '../modules/templates/template.routes';
import {authRoutes} from '../modules/auth/auth.routes';
import {checkoutRoutes} from '../modules/checkout/checkout.routes';
describe.skipIf(process.env.PACKAGEPRO_CONSOLIDATION_DB!=='yes')('DB role and existence on authenticated routes',()=>{
 const app=Fastify();let adm:any,usr:any;
 beforeAll(async()=>{app.setErrorHandler(httpErrorHandler);await app.register(templateRoutes,{prefix:'/api'});await app.register(checkoutRoutes,{prefix:'/api'});await app.register(authRoutes,{prefix:'/api'});await app.ready();
  const u=new URL(process.env.DATABASE_URL||'');if(!/^\/packagepro_e2e_consolidation_[a-z0-9]+$/.test(u.pathname)||process.env.NODE_ENV!=='test')throw Error('disposable DB required');});
 beforeEach(async()=>{await prisma.template.deleteMany();await prisma.user.deleteMany();
  adm=await prisma.user.create({data:{email:'adm@test.invalid',passwordHash:'x',role:'ADMIN'}});
  usr=await prisma.user.create({data:{email:'usr@test.invalid',passwordHash:'x',role:'CUSTOMER'}});});
 afterAll(async()=>{await app.close();await prisma.$disconnect();});
 const tok=(u:any,role:string)=>({authorization:'Bearer '+jwtService.generateAccessToken(u.id,u.email,role as any)});
 const body={name:'probe',category:'x',designData:{}};
 const hit=async(headers:any)=>({tpl:(await app.inject({method:'POST',url:'/api/templates',headers,payload:body})).statusCode,chk:(await app.inject({url:'/api/admin/checkout-attempts/none',headers})).statusCode});
 it('control: real admin, token matches DB, passes both routes',async()=>{
  const r=await hit(tok(adm,'ADMIN'));console.log('A0 control',JSON.stringify(r));expect([401,403]).not.toContain(r.tpl);expect([401,403]).not.toContain(r.chk);
 });
 it('A1 demoted admin: token says ADMIN, DB says CUSTOMER -> 403',async()=>{
  await prisma.user.update({where:{id:adm.id},data:{role:'CUSTOMER'}});
  const r=await hit(tok(adm,'ADMIN'));console.log('A1',JSON.stringify(r),'templates created',await prisma.template.count());
  expect(r.tpl).toBe(403);expect(r.chk).toBe(403);expect(await prisma.template.count()).toBe(0);
 });
 it('A2 promoted user: token says CUSTOMER, DB says ADMIN -> allowed',async()=>{
  await prisma.user.update({where:{id:usr.id},data:{role:'ADMIN'}});
  const r=await hit(tok(usr,'CUSTOMER'));console.log('A2',JSON.stringify(r));
  expect([401,403]).not.toContain(r.tpl);expect([401,403]).not.toContain(r.chk);
 });
 it('A3 deleted user: admin token for a removed row -> 401 or 403',async()=>{
  await prisma.user.delete({where:{id:adm.id}});
  const r=await hit(tok(adm,'ADMIN'));console.log('A3',JSON.stringify(r),'templates',await prisma.template.count());
  expect([401,403]).toContain(r.tpl);expect([401,403]).toContain(r.chk);
 });
 it('B1 deleted user: a non-admin route (/auth/me, module middleware) rejects the token',async()=>{
  const before=(await app.inject({url:'/api/auth/me',headers:tok(usr,'CUSTOMER')})).statusCode;
  await prisma.user.delete({where:{id:usr.id}});
  const after=(await app.inject({url:'/api/auth/me',headers:tok(usr,'CUSTOMER')})).statusCode;
  console.log('B1',before,after);expect(before).toBe(200);expect(after).toBe(401);
 });
 it('B2 normal user is still refused by admin routes; unknown admin-only path stays 403',async()=>{
  const r=await hit(tok(usr,'CUSTOMER'));expect(r.tpl).toBe(403);expect(r.chk).toBe(403);
 });
 it('B3 normal user token with a forged ADMIN claim is refused (token cannot raise the role)',async()=>{
  const r=await hit(tok(usr,'ADMIN'));expect(r.tpl).toBe(403);expect(r.chk).toBe(403);expect(await prisma.template.count()).toBe(0);
 });
 it('B4 demoted admin, non-admin route still works with the DB role',async()=>{
  await prisma.user.update({where:{id:adm.id},data:{role:'CUSTOMER'}});
  expect((await app.inject({url:'/api/auth/me',headers:tok(adm,'ADMIN')})).statusCode).toBe(200);
 });
});
