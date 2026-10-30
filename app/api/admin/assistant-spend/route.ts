import { getSessionUser, isAdmin } from '@/lib/session';
import { getAssistantSpendReport } from '@/lib/assistant/spend-report';
export const dynamic='force-dynamic';
export async function GET(request:Request) {
  const user=await getSessionUser();
  if(!user)return Response.json({error:'Sessão obrigatória.'},{status:401});
  if(!isAdmin(user))return Response.json({error:'Acesso restrito a administradores.'},{status:403});
  const day=new URL(request.url).searchParams.get('day');
  if(day&&(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day))return Response.json({error:'Dia inválido.'},{status:400});
  try{return Response.json(await getAssistantSpendReport(day||undefined),{headers:{'Cache-Control':'no-store'}});}catch{return Response.json({error:'Não foi possível carregar os custos.'},{status:500});}
}
