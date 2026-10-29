import {beforeEach,describe,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({access:vi.fn(),require:vi.fn(),connect:vi.fn(),list:vi.fn(),call:vi.fn(),close:vi.fn(),transport:vi.fn()}));
vi.mock('@/lib/assistant/bling-mcp/auth',()=>({getOfficialBlingAccess:mocks.access}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:mocks.require}));
vi.mock('@modelcontextprotocol/sdk/client/index.js',()=>({Client:class {connect=mocks.connect;listTools=mocks.list;callTool=mocks.call;close=mocks.close;}}));
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js',()=>({StreamableHTTPClientTransport:class {constructor(...args:unknown[]){mocks.transport(...args);}}}));
import {createOfficialBlingMcp} from '@/lib/assistant/bling-mcp/client';
const context={projectId:'p1',userId:'u1'};
beforeEach(()=>{vi.resetAllMocks();mocks.access.mockResolvedValue('secret');mocks.require.mockResolvedValue({context});mocks.list.mockResolvedValue({tools:[{name:'listProducts',inputSchema:{type:'object'}}]});mocks.close.mockResolvedValue(undefined);mocks.call.mockResolvedValue({content:[{type:'text',text:'products'}]});});
describe('official MCP session',()=>{
 it('uses fixed endpoint and explicit bearer, never an authProvider',async()=>{const session=await createOfficialBlingMcp(context);expect(mocks.transport.mock.calls[0][0].toString()).toBe('https://mcp.bling.com.br/mcp');expect(mocks.transport.mock.calls[0][1]).not.toHaveProperty('authProvider');await session!.call('bling_listProducts',{});expect(mocks.call).toHaveBeenCalledWith({name:'listProducts',arguments:{}},undefined,expect.objectContaining({timeout:15000}));await session!.close();});
 it('does not open transport when unconnected',async()=>{mocks.access.mockResolvedValue(null);expect(await createOfficialBlingMcp(context)).toBeNull();expect(mocks.transport).not.toHaveBeenCalled();});
 it('revalidates project and user before every call',async()=>{const session=await createOfficialBlingMcp(context);mocks.require.mockResolvedValue({context:{projectId:'p2',userId:'u1'}});await expect(session!.call('bling_listProducts',{})).rejects.toThrow('Sessão');expect(mocks.call).not.toHaveBeenCalled();});
 it('rejects write tools despite read annotations',async()=>{const session=await createOfficialBlingMcp(context);await expect(session!.call('bling_deleteProduct',{})).rejects.toThrow('permitida');expect(mocks.call).not.toHaveBeenCalled();});
 it('closes and sanitizes discovery failures',async()=>{mocks.list.mockRejectedValue(new Error('Bearer secret'));await expect(createOfficialBlingMcp(context)).rejects.toThrow('Não foi possível');expect(mocks.close).toHaveBeenCalled();});
 it('cancels before executing requests',async()=>{const session=await createOfficialBlingMcp(context);const controller=new AbortController();controller.abort();await expect(session!.call('bling_listProducts',{}, {signal:controller.signal})).rejects.toThrow();expect(mocks.call).not.toHaveBeenCalled();});
 it('bounds repeated discovery cursors',async()=>{mocks.list.mockResolvedValue({tools:[],nextCursor:'loop'});await expect(createOfficialBlingMcp(context)).rejects.toThrow('Não foi possível');expect(mocks.list).toHaveBeenCalledTimes(2);});
});
it('redacts credentials from raw adapter JSON without truncating large fields',async()=>{
 mocks.call.mockResolvedValue({content:[{type:'text',text:JSON.stringify({data:{id:7,nome:'secret',descricao:'x'.repeat(20000)}})}]});
 const session=await createOfficialBlingMcp(context);const result=await session!.callRaw('bling_listProducts',{});
 expect(JSON.stringify(result)).not.toContain('secret');expect(JSON.stringify(result).length).toBeGreaterThan(20000);
});
