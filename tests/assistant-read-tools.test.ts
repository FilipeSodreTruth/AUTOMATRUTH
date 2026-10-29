import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({session:vi.fn(), project:vi.fn(), products:vi.fn(), logs:vi.fn(), count:vi.fn(), bling:vi.fn()}));
vi.mock('@/lib/session',()=>({getSessionUser:mocks.session}));
vi.mock('@/lib/project-context',()=>({getCurrentProject:mocks.project}));
vi.mock('@/lib/prisma',()=>({prisma:{productReview:{findMany:mocks.products,findFirst:mocks.products,count:mocks.count},webhookLog:{findMany:mocks.logs}}}));
vi.mock('@/lib/bling-client',()=>({blingFetch:mocks.bling}));
import {requireAssistantAccess} from '@/lib/assistant/access';
import {executeReadTool,lookupProducts} from '@/lib/assistant/read-tools';
const context={projectId:'p1',userId:'u1'};
beforeEach(()=>{vi.resetAllMocks();mocks.session.mockResolvedValue({id:'u1',role:'operador'});mocks.project.mockResolvedValue({id:'p1'});mocks.products.mockResolvedValue([]);});
describe('assistant authorization',()=>{
 it.each(['cliente','unknown'])('rejects role %s',async(role)=>{mocks.session.mockResolvedValue({id:'u1',role});await expect(requireAssistantAccess()).rejects.toMatchObject({status:403});});
 it('rejects another project and archived projects',async()=>{await expect(requireAssistantAccess('p2')).rejects.toMatchObject({status:403});mocks.project.mockResolvedValue({id:'p1',archivedAt:new Date()});await expect(requireAssistantAccess()).rejects.toMatchObject({status:403});});
});
describe('closed read tools',()=>{
 it.each([{projectId:'p2'},{url:'https://evil'},{method:'POST'}])('rejects untrusted routing arguments %j',async(args)=>{await expect(executeReadTool(context,'search_products',{source:'local',...args})).rejects.toThrow();expect(mocks.products).not.toHaveBeenCalled();});
 it('scopes local products and projects only selected fields',async()=>{mocks.products.mockResolvedValue([{id:'x',sku:'A',gtin:null,originalName:'Name',status:'pending',accessToken:'secret'}]);const result=await lookupProducts(context,{source:'local',sku:'A'});expect(mocks.products.mock.calls[0][0].where).toMatchObject({projectId:'p1',sku:'A'});expect(JSON.stringify(result)).not.toContain('secret');expect(result.complete).toBe(true);});
 it('uses GET, filters exact SKU and stops after five pages as incomplete',async()=>{mocks.bling.mockResolvedValue({ok:true,body:{data:Array.from({length:100},(_,id)=>({id,codigo:id===0?'A':'AB',nome:'Name',accessToken:'secret'}))}});const result=await lookupProducts(context,{source:'bling',sku:'A'});expect(mocks.bling).toHaveBeenCalledTimes(5);for(const call of mocks.bling.mock.calls){expect(call[1].method).toBe('GET');expect(call[2]).toBe('p1');}expect(result.complete).toBe(false);expect(result.products.every(p=>p.sku==='A')).toBe(true);expect(JSON.stringify(result)).not.toContain('secret');});
 it('reports upstream error as incomplete without leaking secrets',async()=>{mocks.bling.mockRejectedValue(new Error('Bearer super-secret https://credentials'));const result=await lookupProducts(context,{source:'bling'});expect(result.complete).toBe(false);expect(result.error).toBeTruthy();expect(JSON.stringify(result)).not.toContain('super-secret');});
 it('only returns linked logs and never raw errors or credentials',async()=>{mocks.products.mockResolvedValue({id:'x'});mocks.logs.mockResolvedValue([{id:'linked',projectId:'p1',productReviewId:'x',status:'error',type:'bling',error:'Bearer secret',payload:'token',url:'secret'}, {id:'orphan',projectId:null,productReviewId:null,status:'error'}]);const result=await executeReadTool(context,'get_product_errors',{id:'x'});expect(mocks.logs.mock.calls[0][0].where.productReview.projectId).toBe('p1');expect(JSON.stringify(result)).not.toContain('secret');expect(JSON.stringify(result)).not.toContain('orphan');});
});
