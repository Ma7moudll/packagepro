import {it,expect} from 'vitest';
import {approvalFrontendBase} from './approval.service';
it('production approval links require HTTPS; local test/development HTTP and configured subpath remain supported',()=>{
 expect(()=>approvalFrontendBase('http://example.test',true)).toThrow(/configured safely/);
 expect(approvalFrontendBase('https://example.test/store/',true)).toBe('https://example.test/store');
 expect(approvalFrontendBase('http://localhost:3001/',false)).toBe('http://localhost:3001');
});
it('production approval base rejects localhost/private hosts and query/hash/userinfo',()=>{
 for(const bad of ['https://localhost/shop','https://127.0.0.1/shop','https://192.168.1.5/shop','https://example.test/shop?x=1','https://example.test/shop#frag','https://user:pass@example.test/shop','',undefined])
  expect(()=>approvalFrontendBase(bad as any,true)).toThrow(/configured safely/);
 expect(approvalFrontendBase('https://example.test/shop',true)).toBe('https://example.test/shop');
});
