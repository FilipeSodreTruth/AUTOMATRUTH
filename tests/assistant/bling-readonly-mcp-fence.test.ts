import {expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({status:vi.fn(),call:vi.fn()}));
vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:state.status}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:async()=>({context:{projectId:'p',userId:'u'}})}));
vi.mock('@/lib/assistant/bling-mcp/client',()=>({createOfficialBlingMcp:async()=>({tools:[{name:'bling_listProducts',description:'Legacy',inputSchema:{type:'object',properties:{}}}],call:state.call,close:async()=>{}})}));
vi.mock('@/lib/assistant/read-tools',()=>({READ_TOOL_DEFINITIONS:[],executeReadTool:vi.fn()}));
import {createAssistantMcp} from '@/lib/assistant/mcp';
it('blocks an already-open legacy session when own app becomes configured',async()=>{state.status.mockResolvedValue({configured:false});const session=await createAssistantMcp({projectId:'p',userId:'u'});try{state.status.mockResolvedValue({configured:true});const result=await session.client.callTool({name:'bling_listProducts',arguments:{}});expect(result.isError).toBe(true);expect(state.call).not.toHaveBeenCalled();}finally{await session.close();}});
