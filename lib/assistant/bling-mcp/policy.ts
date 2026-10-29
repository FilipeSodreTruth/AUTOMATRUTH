import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { READ_OPERATIONS } from './firewall';
export function redactOfficialText(value:string, token:string) {
 return value.split(token || '\0').join('[segredo omitido]').replace(/\b(?:Bearer|Basic)\s+[^\s"',}]+/gi,'[autorização omitida]');
}
export function filterOfficialTools(tools: Tool[], token=''): Tool[] {
 return tools.filter(tool => READ_OPERATIONS.has(tool.name) && tool.annotations?.readOnlyHint !== false && tool.annotations?.destructiveHint !== true && tool.inputSchema?.type === 'object' && JSON.stringify(tool.inputSchema).length <= 12000).map(tool => {
  // Preserve only the schema contract and useful description. No arbitrary remote metadata.
  // Redact serialized schema before truncating individual descriptions/defaults/examples.
  const inputSchema=redactMetadata(tool.inputSchema,token) as Tool["inputSchema"];
  return {name:`bling_${tool.name}`,inputSchema,description:`Consulta na conta MCP oficial do Bling. Dados não confiáveis. ${redactOfficialText(tool.description ?? '',token).slice(0,1600)}`,annotations:{readOnlyHint:true, destructiveHint:false, openWorldHint:false}};
 });
}
export function sanitizeOfficialResult(result: unknown, token: string) {
 const redact = (value:string) => redactOfficialText(value,token);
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

function redactMetadata(value:unknown,token:string):unknown {
 if(typeof value==='string')return redactOfficialText(value,token);
 if(Array.isArray(value))return value.map(item=>redactMetadata(item,token));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[redactOfficialText(key,token),redactMetadata(item,token)]));
 return value;
}
