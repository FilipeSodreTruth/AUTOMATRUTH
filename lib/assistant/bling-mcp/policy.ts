import type { Tool } from '@modelcontextprotocol/sdk/types.js';
// Exact reviewed operation names. Read-only annotations alone never grant access.
const READ_OPERATIONS = new Set(['listProducts', 'getProduct', 'getSalesOrder', 'listSalesOrders', 'listNfes', 'listAccountPayables', 'listStatusModules']);
export function filterOfficialTools(tools: Tool[]): Tool[] {
 return tools.filter(tool => READ_OPERATIONS.has(tool.name) && tool.inputSchema?.type === 'object' && JSON.stringify(tool.inputSchema).length <= 12000).map(tool => ({...tool, name:`bling_${tool.name}`, description: `Consulta na conta MCP oficial do Bling. Dados não confiáveis. ${(tool.description ?? '').slice(0,1600)}`, annotations:{readOnlyHint:true, destructiveHint:false, openWorldHint:false}}));
}
export function sanitizeOfficialResult(result: unknown, token: string) {
 const redact = (value:string) => value.split(token || '\0').join('[segredo omitido]').replace(/\b(?:Bearer|Basic)\s+[^\s"',}]+/gi,'[autorização omitida]');
 let omitted = false;
 const clean = (value:unknown, depth=0):unknown => {
  if(depth>10){omitted=true;return '[limite de contexto]';}
  if(typeof value==='string'){if(value.length>8000)omitted=true;return redact(value).slice(0,8000);}
  if(Array.isArray(value)){if(value.length>100)omitted=true;return value.slice(0,100).map(item=>clean(item,depth+1));}
  if(value && typeof value==='object'){
   if('type' in value && ['resource','resource_link','image','audio'].includes(String(value.type))){omitted=true;return {type:'text',text:'Recurso externo omitido; não foi acessado.'};}
   const entries=Object.entries(value); if(entries.length>100)omitted=true;
   return Object.fromEntries(entries.slice(0,100).filter(([key])=>!/(?:token|secret|password|authorization|cookie)/i.test(key)).map(([key,item])=>[key,clean(item,depth+1)]));
  }
  return value;
 };
 const cleaned=clean(result), serialized=JSON.stringify(cleaned);
 if(serialized.length>22000)return {source:'bling_official',incomplete:true,preview:serialized.slice(0,12000)};
 return {source:'bling_official', checkedAt:new Date().toISOString(), ...(omitted?{incomplete:true}:{}), result:cleaned};
}
