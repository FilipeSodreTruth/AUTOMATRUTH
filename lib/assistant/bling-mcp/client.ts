import { validateReadArguments, type ReadSchema } from './firewall';
import { createBoundedMcpFetch } from './bounded-fetch';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { requireAssistantAccess, type AssistantContext } from '../access';
import { getOfficialBlingAccess } from './auth';
import { filterOfficialTools, sanitizeOfficialResult, sanitizeOfficialRaw } from './policy';
export const OFFICIAL_BLING_ENDPOINT = 'https://mcp.bling.com.br/mcp';
export async function createOfficialBlingMcp(context: AssistantContext, options:{signal?:AbortSignal}={}) {
 const signal = options.signal ? AbortSignal.any([options.signal,AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000);
 await verifyContext(context);
 const token = await getOfficialBlingAccess(context,{signal});
 if(!token)return null;
 const client=new Client({name:'automatruth-read-only',version:'1.0.0'});
 // No authProvider: never follow a server challenge into a wider read/write grant.
 const schemas=new Map<string,ReadSchema>();
 const transport=new StreamableHTTPClientTransport(new URL(OFFICIAL_BLING_ENDPOINT),{fetch:createBoundedMcpFetch(fetch,{schemas}),reconnectionOptions:{maxRetries:0,initialReconnectionDelay:1000,maxReconnectionDelay:1000,reconnectionDelayGrowFactor:1},requestInit:{headers:{Authorization:`Bearer ${token}`}}});
 try {
  await client.connect(transport,{signal,timeout:15000});
  let cursor:string|undefined;const seen=new Set<string>();const discovered=[];
  for(let page=0;page<5;page++){
   const result=await client.listTools(cursor?{cursor}:{},{signal,timeout:10000});
   if(result.tools.length>100)throw new Error("budget");
   discovered.push(...result.tools);
   if(discovered.length>100)throw new Error('budget');
   cursor=result.nextCursor;
   if(!cursor)break;
   if(seen.has(cursor)||page===4)throw new Error('pagination');
   seen.add(cursor);
  }
  const tools=filterOfficialTools(discovered,token);
  for(const tool of tools)schemas.set(tool.name.slice(6),tool.inputSchema);
  if(new Set(tools.map(tool=>tool.name)).size!==tools.length)throw new Error('duplicate');
  const callRaw = async(name:string,args:Record<string,unknown>,callOptions:{signal?:AbortSignal}={})=>{
   await verifyContext(context);
   const callSignal=callOptions.signal?AbortSignal.any([callOptions.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000);
   callSignal.throwIfAborted();
   const currentToken=await getOfficialBlingAccess(context,{signal:callSignal});
   if(currentToken!==token)throw new Error('Conexão oficial alterada; repita a consulta.');
   if(!tools.some(tool=>tool.name===name)||!validateReadArguments(schemas.get(name.slice(6))!,args)||JSON.stringify(args).length>12000)throw new Error('Ferramenta oficial não permitida.');
   try {
    const result=await client.callTool({name:name.slice(6),arguments:args},undefined,{signal:callSignal,timeout:15000});
    if(result.isError)throw new Error('upstream');
    return sanitizeOfficialRaw(result,token);
   }catch {throw new Error('Consulta no MCP oficial indisponível. Refine a consulta ou reconecte a conta.');}
  };
  return {tools,callRaw,call:async(name:string,args:Record<string,unknown>,callOptions:{signal?:AbortSignal}={})=>{
   return sanitizeOfficialResult(await callRaw(name,args,callOptions),token);
  },close:()=>client.close()};
 }catch {await client.close().catch(()=>{});throw new Error('Não foi possível consultar o MCP oficial do Bling. Reconecte a conta ou tente novamente.');}
}
async function verifyContext(context:AssistantContext){
 const current=await requireAssistantAccess(context.projectId);
 if(current.context.userId!==context.userId||current.context.projectId!==context.projectId)throw new Error('Sessão alterada.');
}
