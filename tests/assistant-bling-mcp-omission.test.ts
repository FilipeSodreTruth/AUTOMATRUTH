import {it,expect,vi} from 'vitest';
import {createOfficialProductReader} from '@/lib/assistant/bling-mcp/products';
import {countOfficialProducts} from '@/lib/assistant/bling-mcp/count';
const schema={type:'object',properties:{pagina:{type:'integer'},limite:{type:'integer'},criterio:{type:'string'},tipo:{type:'string'},buscar_tudo:{type:'boolean'},fields:{type:'array',items:{type:'string'}}}};
function reader(totals:Record<string,number>,partial=false){return createOfficialProductReader({tools:[{name:'bling_listProducts',inputSchema:schema}],callRaw:vi.fn(async(_name,args)=>{
 if(args.criterio==='5')return {content:[{type:'text',text:JSON.stringify({data:[]})+'\n---\nNota: Retornados registros ativos. 6 registro(s) foram omitidos desta listagem (excluídos e/ou inativos).'}]};
 if(partial&&args.criterio==='3')throw new Error('failed');
 const total=totals[String(args.criterio)];const offset=(Number(args.pagina)-1)*100;
 return {structuredContent:{data:Array.from({length:Math.max(0,Math.min(100,total-offset))},(_,i)=>({id:Number(args.criterio)*100000+offset+i+1}))}};
})})!;}
it('marks record omission incomplete while ignoring harmless field projection notes',async()=>{
 await expect(reader({'2':1,'3':0,'4':1}).page(1,5,'P')).rejects.toThrow();
});
it.each([[44,0,6],[13,7,2]])('counts all only from complete disjoint status filters %i %i %i',async(a,i,e)=>{
 vi.useFakeTimers();try{const promise=countOfficialProducts({projectId:'p',userId:'u'},{criterion:5,type:'P'},reader({'2':a,'3':i,'4':e}));await vi.runAllTimersAsync();const result=await promise;expect(result).toMatchObject({total:a+i+e,complete:true,method:'sum_disjoint_statuses',components:{active:{total:a},inactive:{total:i},excluded:{total:e}}});}finally{vi.useRealTimers();}
});
it('never sums an incomplete component',async()=>{
 vi.useFakeTimers();try{const promise=countOfficialProducts({projectId:'p',userId:'u'},{criterion:5,type:'V'},reader({'2':3,'3':1,'4':2},true));await vi.runAllTimersAsync();expect(await promise).toMatchObject({total:null,complete:false});}finally{vi.useRealTimers();}
});
it('does not treat omitted fields as omitted records',async()=>{
 const r=createOfficialProductReader({tools:[{name:'bling_listProducts',inputSchema:schema}],callRaw:vi.fn(async()=>({content:[{type:'text',text:JSON.stringify({data:[{id:7}]})+'\n---\nNota: campos não solicitados foram omitidos; fields=id.'}]}))})!;
 expect(await r.page(1,5,'P')).toEqual([{id:7}]);expect(r.hasOmission(5,'P')).toBe(false);
});
it('keeps every fallback component in the requested kind and rejects observed overlap',async()=>{
 vi.useFakeTimers();try{
 const call=vi.fn(async(_name,args)=>({content:[{type:'text',text:JSON.stringify({data:args.pagina===1?[{id:7}]:[]})+(args.criterio==='5'?'\n---\nNota: 2 registro(s) foram omitidos desta listagem (excluídos e/ou inativos).':'')}]}));
 const r=createOfficialProductReader({tools:[{name:'bling_listProducts',inputSchema:schema}],callRaw:call})!;
 const promise=countOfficialProducts({projectId:'p',userId:'u'},{criterion:5,type:'V'},r);await vi.runAllTimersAsync();expect(await promise).toMatchObject({total:null,complete:false,method:'sum_disjoint_statuses'});
 expect(new Set(call.mock.calls.map(([,args])=>args.criterio))).toEqual(new Set(['5','2','3','4']));for(const [,args] of call.mock.calls)expect(args.tipo).toBe('V');
 }finally{vi.useRealTimers();}
});
