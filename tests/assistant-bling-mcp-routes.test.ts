import { beforeEach, expect, test, vi } from 'vitest';
const mocks=vi.hoisted(()=>({access:vi.fn(),start:vi.fn(),finish:vi.fn(),disconnect:vi.fn(),status:vi.fn()}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:mocks.access}));
vi.mock('@/lib/assistant/bling-mcp/auth',()=>({startOfficialBlingConnection:mocks.start,finishOfficialBlingConnection:mocks.finish,disconnectOfficialBling:mocks.disconnect,getOfficialBlingStatus:mocks.status}));
import { GET,POST,DELETE } from '@/app/api/assistant/bling-mcp/route';
import { GET as callback } from '@/app/api/assistant/bling-mcp/callback/route';
const url='http://localhost:3000/api/assistant/bling-mcp';
beforeEach(()=>{vi.clearAllMocks();mocks.access.mockResolvedValue({context:{projectId:'p1',userId:'u1'}});mocks.status.mockResolvedValue({connected:false,needsReconnect:false,connectedAt:null});mocks.start.mockResolvedValue({authorizationUrl:'https://mcp.bling.com.br/authorize'});mocks.finish.mockResolvedValue(undefined);});
test('old authorization endpoints are permanently disabled without invoking OAuth',async()=>{
 const {POST:start}=await import('@/app/api/assistant/bling-mcp/start/route');
 for (const handler of [POST,start,callback]) {
 const response=await handler(new Request(`${url}?projectId=p1&state=s&code=c`,{method:handler===callback?'GET':'POST'}));
 expect(response.status).toBe(410);
 expect(response.headers.get('location')).toBeNull();
 }
 expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.finish).not.toHaveBeenCalled();
});
test('local status and disconnect remain protected and usable',async()=>{
 expect((await GET(new Request(url))).status).toBe(400);
 expect((await GET(new Request(`${url}?projectId=p1`))).status).toBe(200);
 expect((await DELETE(new Request(`${url}?projectId=p1`,{method:'DELETE',headers:{origin:'https://evil.example'}}))).status).toBe(403);
 expect((await DELETE(new Request(`${url}?projectId=p1`,{method:'DELETE'}))).status).toBe(200);
 expect(mocks.disconnect).toHaveBeenCalledWith({projectId:'p1',userId:'u1'});
});
