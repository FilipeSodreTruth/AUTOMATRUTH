import { describe,it,expect,vi } from 'vitest';
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:vi.fn(async()=>({context:{userId:'u',projectId:'p'}}))}));
vi.mock('@/lib/assistant/store',()=>({listConversations:vi.fn(async()=>[]),createConversation:vi.fn(async()=>({id:'c'}))}));
import {GET,POST} from '@/app/api/assistant/conversations/route';
describe('assistant routes',()=>{
 it('lists authorized conversations',async()=>expect(await (await GET(new Request('http://localhost/api/assistant/conversations?projectId=p'))).json()).toEqual({conversations:[]}));
 it('rejects cross-origin writes',async()=>expect((await POST(new Request('http://localhost/api/assistant/conversations?projectId=p',{method:'POST',headers:{origin:'https://evil.test'},body:'{}'}))).status).toBe(403));
 it('requires an explicit project',async()=>expect((await GET(new Request('http://localhost/api/assistant/conversations'))).status).toBe(400));
});
