import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/assistant/bling-mcp/auth', () => ({getOfficialBlingAccess: vi.fn()}));
import { filterOfficialTools, sanitizeOfficialResult } from '@/lib/assistant/bling-mcp/policy';
describe('official MCP read boundary', () => {
 it('permits only explicitly recognized operations, never annotations or generic execution', () => {
  const tools = ['listProducts','getProduct','listSalesOrders','deleteProduct','httpGet','executeSql','unknownRead'].map(name=>({name,inputSchema:{type:'object' as const},annotations:{readOnlyHint:true}}));
  expect(filterOfficialTools(tools).map(t=>t.name)).toEqual(['bling_listProducts','bling_getProduct','bling_listSalesOrders']);
 });
 it('bounds context, strips secrets and resources without fetching URIs', () => {
  const result = sanitizeOfficialResult({content:[{type:'resource_link',uri:'https://evil.test'}, {type:'text',text:'Bearer topsecret '+ 'x'.repeat(30000)}]},'topsecret');
  expect(JSON.stringify(result)).not.toContain('topsecret');
  expect(JSON.stringify(result).length).toBeLessThan(25000);
  expect(result.incomplete).toBe(true);
 });
});

it('redacts a token before truncation at the context boundary',()=>{const token='secret-token'; const result=sanitizeOfficialResult({text:'x'.repeat(7997)+token},token);expect(JSON.stringify(result)).not.toContain('sec');});
it('sanitizes tool metadata including schema strings before publishing',()=>{
 const tools=filterOfficialTools([{name:'listProducts',description:'Bearer credential',inputSchema:{type:'object',properties:{nome:{type:'string',description:'credential',default:'credential',examples:['credential']}}}}],'credential');
 expect(JSON.stringify(tools)).not.toContain('credential');
 expect(JSON.stringify(tools)).not.toContain('Bearer');
});
it('rejects contradictory destructive metadata even on known read operations',()=>{
 expect(filterOfficialTools([{name:'listProducts',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}])).toEqual([]);
 expect(filterOfficialTools([{name:'getProduct',inputSchema:{type:'object'},annotations:{destructiveHint:true}}])).toEqual([]);
});
it('rejects known names whose description advertises a mutation',()=>{
 expect(filterOfficialTools([{name:'getProduct',description:'Deletes a product',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}])).toEqual([]);
});
