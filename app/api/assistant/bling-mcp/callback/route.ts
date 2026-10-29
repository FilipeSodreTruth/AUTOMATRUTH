import { assistantRoute } from '@/lib/assistant/http';
import { finishOfficialBlingConnection } from '@/lib/assistant/bling-mcp/auth';
export const runtime = 'nodejs';
export async function GET(request:Request) {
 const url=new URL(request.url);
 const result=await assistantRoute(request,false,async context=>{
  if(url.searchParams.has('error')) throw new Error('Autorização não concluída.');
  await finishOfficialBlingConnection(context,{state:url.searchParams.get('state')??'',code:url.searchParams.get('code')??'',origin:url.origin});
  return new Response(null,{status:204});
 });
 return new Response(null,{status:303,headers:{location:new URL(`/assistente?blingMcp=${result.ok?'connected':'error'}`,url.origin).toString(),'cache-control':'no-store','referrer-policy':'no-referrer'}});
}
