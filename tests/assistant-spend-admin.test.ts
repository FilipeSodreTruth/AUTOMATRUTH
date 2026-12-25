import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({session:vi.fn(),report:vi.fn(),save:vi.fn()}));
vi.mock('@/lib/session',()=>({getSessionUser:mocks.session,isAdmin:(u:any)=>u?.role==='admin'}));
vi.mock('@/lib/assistant/spend-report',()=>({getAssistantSpendReport:mocks.report}));
vi.mock('@/lib/assistant/spend',()=>({saveAssistantPolicy:mocks.save}));
import { GET } from '@/app/api/admin/assistant-spend/route';
import { PUT } from '@/app/api/admin/assistant-spend/policy/route';
const policy={dailyMessagesPerUser:100,dailyProjectUsd:5,maxTurnUsd:0.25,minIntervalSeconds:5,maxConcurrentTurns:3,paused:false};
function request(body:unknown,origin='https://app.test'){return new Request('https://app.test/api/admin/assistant-spend/policy',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});}
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({role:'admin'});mocks.report.mockResolvedValue({total:{costUsd:1,heldUsd:2}});});
afterEach(()=>vi.unstubAllEnvs());
describe('assistant spend admin access',()=>{
 it('salva limites pelo domínio público atrás do proxy e recusa domínio externo',async()=>{
  vi.stubEnv('APP_BASE_URL','https://app.test');
  const payload={projectId:'project-1',policy};
  const make=(origin:string)=>new Request('http://0.0.0.0:3000/api/admin/assistant-spend/policy',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify(payload)});
  expect((await PUT(make('https://app.test'))).status).toBe(200);
  expect(mocks.save).toHaveBeenCalledWith('project-1',policy);
  mocks.save.mockClear();
  expect((await PUT(make('https://evil.test'))).status).toBe(403);
  expect(mocks.save).not.toHaveBeenCalled();
 });
 it.each([null,{role:'operador'},{role:'cliente'}])('denies private costs and policy mutations for %j',async user=>{mocks.session.mockResolvedValue(user);expect((await GET(new Request('https://app.test/api/admin/assistant-spend'))).status).toBe(user?403:401);expect((await PUT(request({projectId:null,policy}))).status).toBe(user?403:401);expect(mocks.report).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('validates exact calendar days',async()=>{expect((await GET(new Request('https://app.test/api/admin/assistant-spend?day=2026-02-30'))).status).toBe(400);expect(mocks.report).not.toHaveBeenCalled();});
 it('returns admin report without shared caching',async()=>{const response=await GET(new Request('https://app.test/api/admin/assistant-spend?day=2026-10-30'));expect(response.headers.get('cache-control')).toBe('no-store');expect(mocks.report).toHaveBeenCalledWith('2026-10-30');});
 it('requires matching origin and bounds input bytes',async()=>{expect((await PUT(request({projectId:null,policy},'https://evil.test'))).status).toBe(403);expect((await PUT(request({huge:'x'.repeat(5000)}))).status).toBe(413);expect(mocks.save).not.toHaveBeenCalled();});
 it('rejects unknown fields and invalid numbers without reflecting submitted values',async()=>{const response=await PUT(request({projectId:null,policy:{...policy,maxTurnUsd:9999,secret:'sensitive'}}));expect(response.status).toBe(400);expect(await response.text()).not.toContain('sensitive');expect(mocks.save).not.toHaveBeenCalled();});
 it('saves a valid policy only after authorization',async()=>{expect((await PUT(request({projectId:'project-1',policy}))).status).toBe(200);expect(mocks.save).toHaveBeenCalledWith('project-1',policy);});
});
