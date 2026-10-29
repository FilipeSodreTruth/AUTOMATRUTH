import {beforeEach,describe,it,expect,vi} from 'vitest';
const db=vi.hoisted(()=>({assistantLease:{updateMany:vi.fn(),create:vi.fn(),deleteMany:vi.fn()},assistantConversation:{findFirst:vi.fn()},assistantComparison:{findFirst:vi.fn(),update:vi.fn()},$transaction:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:db}));
vi.mock('@/lib/assistant/agent',()=>({runAssistantTurn:vi.fn()}));
vi.mock('@/lib/assistant/read-tools',()=>({lookupProducts:vi.fn()}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:vi.fn()}));
import {lookupProducts} from '@/lib/assistant/read-tools';
import {withLease,getComparison,getConversation,stepComparison} from '@/lib/assistant/store';
const context={projectId:'p',userId:'u'};
beforeEach(()=>vi.resetAllMocks());
describe('assistant persistence isolation and concurrency',()=>{
 it('scopes history to author and project',async()=>{db.assistantConversation.findFirst.mockResolvedValue(null);await expect(getConversation(context,'foreign')).rejects.toMatchObject({status:404});expect(db.assistantConversation.findFirst).toHaveBeenCalledWith({where:{...context,id:'foreign'}});});
 it('scopes reports to author and project',async()=>{db.assistantComparison.findFirst.mockResolvedValue(null);await expect(getComparison(context,'foreign')).rejects.toMatchObject({status:404});expect(db.assistantComparison.findFirst).toHaveBeenCalledWith({where:{...context,id:'foreign'}});});
 it('does not run a second concurrent operation',async()=>{db.assistantLease.updateMany.mockResolvedValue({count:0});db.assistantLease.create.mockRejectedValue(new Error('unique'));const action=vi.fn();await expect(withLease(context,'chat',action)).rejects.toMatchObject({status:409});expect(action).not.toHaveBeenCalled();});
 it('releases only its own fencing token after failure',async()=>{db.assistantLease.updateMany.mockResolvedValue({count:1});await expect(withLease(context,'chat',async()=>{throw new Error('provider');})).rejects.toThrow('provider');expect(db.assistantLease.deleteMany).toHaveBeenCalledWith({where:{id:JSON.stringify(['p','u','chat']),token:expect.any(String)}});});
});

describe('comparison checkpoints',()=>{
 it('processes at most five rows, caching duplicate lookups and preserving each original line',async()=>{
  db.assistantLease.updateMany.mockResolvedValue({count:1});
  db.$transaction.mockImplementation(async action=>action(db));
  const inputs=Array.from({length:7},(_,i)=>({row:i+2,sku:'001',gtin:'',name:'linha '+i}));
  const comparison={id:'c',state:'pending',inputs,results:[],cache:{}};
  db.assistantComparison.findFirst.mockResolvedValue(comparison);
  db.assistantComparison.update.mockImplementation(async({data})=>({...comparison,...data}));
  vi.mocked(lookupProducts).mockResolvedValue({products:[],complete:true,checkedAt:'2026-10-29'});
  const result=await stepComparison(context,'c');
  expect(result.results).toHaveLength(5);expect(result.state).toBe('pending');
  expect(lookupProducts).toHaveBeenCalledTimes(1);
  expect((result.results as unknown as Array<Record<string,unknown>>)[4]).toMatchObject({row:6,name:'linha 4',sku:'001',duplicate:true});
  expect(db.assistantComparison.update).toHaveBeenCalledTimes(5);
 });
});
