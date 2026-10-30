import {createReadonlyBlingTools} from './tools';
import type {AssistantContext} from '../access';
import type {ReadonlyOptions} from './client';
import {lookupOfficialProducts} from '../bling-mcp/products';
export {projectOfficialProduct as projectReadonlyProduct} from '../bling-mcp/products';
export function createReadonlyProductReader(session:NonNullable<Awaited<ReturnType<typeof createReadonlyBlingTools>>>,options:{signal?:AbortSignal}={}){
 if(!session.tools.some(t=>t.name==='bling_read_list_products'))throw new Error('Escopo de produtos indisponível.');
 return {page:async(page:number,criterion:number,type:string,filters:Record<string,unknown>={},_idsOnly=true,callOptions:{signal?:AbortSignal}={})=>{
 const body=await session.callRaw('bling_read_list_products',{pagina:page,limite:100,criterio:criterion,tipo:type,...filters},{signal:callOptions.signal??options.signal});return body.data as any[];
 },detail:async(id:string,callOptions:{signal?:AbortSignal}={})=>{const body=await session.callRaw('bling_read_get_product',{id},{signal:callOptions.signal??options.signal});if(String(body.data?.id)!==id||typeof body.data?.nome!=='string')throw new Error('Produto inválido.');return body.data;},hasOmission:()=>false,hasStatusOverlap:()=>false};
}
export async function lookupReadonlyProducts(context:AssistantContext,args:{sku?:string;gtin?:string;name?:string},options:ReadonlyOptions={}){
 let session:Awaited<ReturnType<typeof createReadonlyBlingTools>>=null;const checkedAt=new Date().toISOString();
 try{session=await createReadonlyBlingTools(context,options);if(!session)throw new Error('Conexão indisponível.');const result=await lookupOfficialProducts(createReadonlyProductReader(session,options),args,options);return {...result,scope:'Busca nos produtos de todos os estados, incluindo excluídos; todos os tipos, incluindo variações. Correspondência exata para SKU.',connection:'bling_readonly' as const,...(result.error?{error:'Não foi possível concluir a consulta no aplicativo próprio. Não é possível confirmar ausência.'}:{})};}
 catch{return {products:[],complete:false,checkedAt,connection:'bling_readonly' as const,error:'A consulta do aplicativo próprio está indisponível. Nenhuma outra conta foi consultada.'};}finally{await session?.close();}
}
