import {expect,it,vi,beforeEach} from 'vitest';
const state=vi.hoisted(()=>({call:vi.fn(),close:vi.fn(),access:vi.fn(),status:vi.fn(),initialize:vi.fn()}));
vi.mock('@/lib/assistant/investigation/workspace',async(importOriginal)=>({...await importOriginal<any>(),createInvestigationWorkspace:()=>({tools:[{name:'workspace_describe',inputSchema:{type:'object'}}],call:state.call,close:state.close})}));
vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:state.status}));
vi.mock('@/lib/assistant/bling-readonly/tools',()=>({createReadonlyBlingTools:state.initialize}));
vi.mock('@/lib/assistant/bling-mcp/client',()=>({createOfficialBlingMcp:async()=>null}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:state.access}));
vi.mock('@/lib/assistant/read-tools',()=>({READ_TOOL_DEFINITIONS:[],executeReadTool:vi.fn()}));
import {createAssistantMcp} from '@/lib/assistant/mcp';
beforeEach(()=>{vi.resetAllMocks();state.access.mockResolvedValue({context:{userId:'u',projectId:'p'}});state.status.mockResolvedValue({configured:false})});
it('exposes a session workspace and closes it',async()=>{
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 expect((await mcp.client.listTools()).tools.map(t=>t.name)).toContain('workspace_describe');
 state.call.mockResolvedValue({capabilities:[],verified:false});
 const result=await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 expect(JSON.parse((result.content as any)[0].text).verified).toBe(false);
 expect(state.access).toHaveBeenCalledTimes(1);
 await mcp.close();expect(state.close).toHaveBeenCalledOnce();
});
it('rejects changed identity before workspace access and returns safe correction',async()=>{
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 state.access.mockResolvedValue({context:{userId:'other',projectId:'p'}});
 const result=await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 expect(state.call).not.toHaveBeenCalled();
 expect(JSON.parse((result.content as any)[0].text)).toMatchObject({code:expect.any(String),hint:expect.any(String)});
 await mcp.close();
});

it('preserves only trusted correction hints, never exception messages',async()=>{
 const {WorkspaceError}=await import('@/lib/assistant/investigation/workspace');
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 state.call.mockRejectedValue(new WorkspaceError('INVALID_FIELD','SELECT secret FROM private','Inspect columns and choose price.'));
 const response=await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 const result=JSON.parse((response.content as any)[0].text);
 expect(result).toMatchObject({code:'INVALID_FIELD',hint:'Inspect columns and choose price.'});
 expect(JSON.stringify(result)).not.toContain('SELECT secret');await mcp.close();
});
it('bounds stalled status initialization by the turn signal',async()=>{
 state.status.mockReturnValue(new Promise(()=>{}));
 const controller=new AbortController();
 const pending=createAssistantMcp({userId:'u',projectId:'p'},undefined,{signal:controller.signal});
 controller.abort();await expect(pending).rejects.toThrow(/iniciar|limite|encerrad/i);
});
it('closes an authenticated tool session that arrives after initialization cancellation',async()=>{
 state.status.mockResolvedValue({configured:true});
 let resolve!: (value:any)=>void;const lateClose=vi.fn();
 state.initialize.mockReturnValue(new Promise(r=>{resolve=r}));
 const controller=new AbortController();
 const pending=createAssistantMcp({userId:'u',projectId:'p'},undefined,{signal:controller.signal});
 await vi.waitFor(()=>expect(state.initialize).toHaveBeenCalledOnce());
 controller.abort();await expect(pending).rejects.toThrow();
 resolve({tools:[],close:lateClose});await vi.waitFor(()=>expect(lateClose).toHaveBeenCalledOnce());
});
it('does not trust plain error objects that mimic structured correction fields',async()=>{
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 state.call.mockRejectedValue({code:'INVALID_FIELD',hint:'SELECT private secret',message:'token'});
 const response=await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 const result=JSON.parse((response.content as any)[0].text);
 expect(result.code).toBe('READ_TOOL_FAILED');expect(JSON.stringify(result)).not.toContain('private');await mcp.close();
});
it('keeps typed collection recovery hints without leaking internal messages',async()=>{
 const {CollectionError}=await import('@/lib/assistant/investigation/sources');
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 state.call.mockRejectedValue(new CollectionError('INVALID_FILTER','Use declared filters from source discovery.'));
 const response=await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 expect(JSON.parse((response.content as any)[0].text)).toMatchObject({code:'INVALID_FILTER',hint:'Use declared filters from source discovery.'});await mcp.close();
});
it('verifies project identity as well as user before each workspace call',async()=>{
 const mcp=await createAssistantMcp({userId:'u',projectId:'p'});
 state.access.mockResolvedValue({context:{userId:'u',projectId:'other'}});
 await mcp.client.callTool({name:'workspace_describe',arguments:{}});
 expect(state.call).not.toHaveBeenCalled();await mcp.close();
});
