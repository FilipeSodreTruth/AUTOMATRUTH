import { z } from 'zod';
import { getSessionUser, isAdmin } from '@/lib/session';
import { readLimitedBody, AssistantHttpError } from '@/lib/assistant/http';
import { policySchema } from '@/lib/assistant/spend-policy';
import { saveAssistantPolicy } from '@/lib/assistant/spend';
const bodySchema=z.object({projectId:z.string().trim().min(1).max(160).nullable(),policy:policySchema}).strict();
export async function PUT(request:Request) {
  const user=await getSessionUser();
  if(!user)return Response.json({error:'Sessão obrigatória.'},{status:401});
  if(!isAdmin(user))return Response.json({error:'Acesso restrito a administradores.'},{status:403});
  const origin=request.headers.get('origin');
  if(origin!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'Origem não permitida.'},{status:403});
  try{
    const bytes=await readLimitedBody(request,4096);
    let raw:unknown;
    try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return Response.json({error:'Dados inválidos.'},{status:400});}
    const parsed=bodySchema.safeParse(raw);
    if(!parsed.success)return Response.json({error:'Limites inválidos. Verifique os valores e o teto diário.'},{status:400});
    await saveAssistantPolicy(parsed.data.projectId,parsed.data.policy);
    return Response.json({ok:true});
  }catch(error){return Response.json({error:error instanceof AssistantHttpError?error.message:'Não foi possível salvar os limites.'},{status:error instanceof AssistantHttpError?error.status:500});}
}
