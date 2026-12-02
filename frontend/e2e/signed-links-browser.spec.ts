import {test,expect} from '@playwright/test'
// Real browser, real frontend. The backend is mocked: its signing, 5-minute limit and permission checks are proven by the backend suites.
// This spec proves what a browser does with the signed href: click, middle-click, ctrl-click (new tab), renewal before expiry, no URL in console.
const order={id:'ui-fixture',orderNumber:'UI-ONLY-TEST',status:'awaiting_approval',currency:'EGP',subtotal:20,tax:0,total:20,shipping:0,items:[{productType:'box',quantity:10,dimensions:{length:20,width:20,height:20}}],currentApprovalRequest:{id:'request-current',status:'pending',proofUrl:'/api/files/approval-snapshots/request-current/proof.pdf',proofFileId:'proof-current',expiresAt:'2026-12-30T00:00:00Z',deliveryState:'uncertain',current:true},design:{files:[]}}
const SIGNED=/^http:\/\/localhost:3000\/api\/files\/approval-snapshots\/request-current\/proof\.pdf\?exp=\d+&sig=[0-9a-f]{64}$/
async function setup(context:any,page:any){
  const state={signs:0,fileHits:[] as {url:string,status:number}[],raw401:0}
  await page.addInitScript(()=>{localStorage.setItem('user',JSON.stringify({id:'fixture',email:'fixture@test.local',name:'Fixture',role:'TRADER'}));localStorage.setItem('language','en');localStorage.setItem('accessToken','synthetic-ui-only')})
  // The file endpoint behaves like the real one: no valid exp+sig means 401, which is what a raw href used to get.
  const fileRoute=(r:any)=>{
    const u=new URL(r.request().url());const ok=u.searchParams.get('sig')?.length===64&&Number(u.searchParams.get('exp'))*1000>Date.now()
    state.fileHits.push({url:r.request().url(),status:ok?200:401});if(!ok)state.raw401++
    return ok?r.fulfill({status:200,contentType:'text/html',body:'<html><body>PDF-OK</body></html>'}):r.fulfill({status:401,contentType:'application/json',body:'{"success":false}'})
  }
  await context.route('http://localhost:3000/api/**',(r:any)=>{
    const url=r.request().url()
    if(url.includes('/api/files/')&&!url.includes('/files/sign'))return fileRoute(r)
    if(url.includes('/files/sign')){
      state.signs++;const n=state.signs;const exp=Math.floor(Date.now()/1000)+(n===1?40:300) // first link lives 40s, so the 30s early renewal happens after ~10s
      return r.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data:{url:`/api/files/approval-snapshots/request-current/proof.pdf?exp=${exp}&sig=${String(n).padStart(64,'a').replace(/[^0-9a-f]/g,'a')}`,expiresAt:exp}})})
    }
    if(url.includes('/orders/'))return r.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data:order})})
    return r.abort()
  })
  return state
}
test('signed href: normal click, middle-click, ctrl-click new tab, renewal before expiry, nothing in the console',async({page,context})=>{
  const logs:string[]=[];page.on('console',m=>logs.push(m.text()));context.on('page',p=>p.on('console',m=>logs.push(m.text())))
  const state=await setup(context,page)
  await page.goto('/orders/ui-fixture/approve?token=ui-only')
  const proof=page.getByTestId('current-approval-proof')
  await expect(proof).toHaveAttribute('href',SIGNED)                      // the href itself is the signed URL
  const href1=await proof.getAttribute('href');expect(href1).toMatch(SIGNED)
  const target=await proof.getAttribute('target')
  // 1. normal click
  const [clicked]=await Promise.all([context.waitForEvent('page',{timeout:10000}).catch(()=>null),proof.click()])
  const normalUrl=clicked?clicked.url():page.url()
  if(clicked)await clicked.waitForLoadState().catch(()=>{})
  test.info().annotations.push({type:'normal-click',description:`target=${target} opened=${clicked?'new page':'same page'} url=${normalUrl.replace(/sig=[0-9a-f]+/,'sig=…')}`})
  expect(normalUrl).toMatch(/proof\.pdf\?exp=\d+&sig=[0-9a-f]{64}/)
  if(clicked)await clicked.close();else{await page.goBack();await expect(proof).toHaveAttribute('href',SIGNED)}
  // 2. middle-click
  const [mid]=await Promise.all([context.waitForEvent('page',{timeout:10000}),proof.click({button:'middle'})])
  await mid.waitForLoadState();expect(mid.url()).toMatch(/proof\.pdf\?exp=\d+&sig=[0-9a-f]{64}/);await expect(mid.locator('body')).toHaveText('PDF-OK');await mid.close()
  // 3. ctrl-click (open in new tab)
  const [ctrl]=await Promise.all([context.waitForEvent('page',{timeout:10000}),proof.click({modifiers:['Control']})])
  await ctrl.waitForLoadState();expect(ctrl.url()).toMatch(/proof\.pdf\?exp=\d+&sig=[0-9a-f]{64}/);await expect(ctrl.locator('body')).toHaveText('PDF-OK');await ctrl.close()
  // 4. renewal: the first link lives 40s; the page must replace it on its own before it expires
  await expect.poll(async()=>await proof.getAttribute('href'),{timeout:45000,intervals:[1000]}).not.toBe(href1)
  const href2=await proof.getAttribute('href');expect(href2).toMatch(SIGNED);expect(state.signs).toBeGreaterThanOrEqual(2)
  const [renewed]=await Promise.all([context.waitForEvent('page',{timeout:10000}),proof.click({button:'middle'})])
  await renewed.waitForLoadState();await expect(renewed.locator('body')).toHaveText('PDF-OK');await renewed.close()
  // 5. no unsigned request ever reached the file endpoint, and no signed URL is in the console
  expect(state.raw401).toBe(0)
  expect(logs.filter(l=>/sig=[0-9a-f]{16}/.test(l))).toEqual([])
  test.info().annotations.push({type:'file-hits',description:state.fileHits.map(h=>h.status).join(',')+` signs=${state.signs}`})
})
