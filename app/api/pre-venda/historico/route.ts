import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { readMeeting } from "@/lib/meeting-project";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => Response.json({ok:false,error}, {status,headers});

async function access() {
  const user = await getSessionUser();
  if (!user) return fail(401,"Entre novamente.");
  if (user.clientAccountId || !["operador","admin"].includes(user.role)) return fail(403,"Acesso restrito à equipe.");
  const team = await prisma.team.findFirst({
    where:{active:true,members:{some:{id:user.id}}},
    select:{id:true,name:true}
  });
  if (!team) return fail(403,"Você precisa pertencer a uma equipe ativa para compartilhar reuniões.");
  return {teamId:team.id, team:team.name, authorId:user.id};
}

const missing = () => fail(404,"Esta reunião não está disponível.");
export async function GET(request:Request) {
  const auth = await access();
  if (auth instanceof Response) return auth;
  const {teamId,team,authorId} = auth;
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (id) {
    const record = await prisma.salesMeeting.findFirst({where:{id,teamId},select:{payload:true}});
    return record ? Response.json({ok:true,meeting:readMeeting(record.payload)},{headers}) : missing();
  }
  const entries = await prisma.salesMeeting.findMany({
    where:{teamId}, orderBy:[{createdAt:"desc"},{id:"desc"}], take:100,
    select:{id:true,client:true,cnpj:true,total:true,createdAt:true,authorId:true,author:{select:{name:true}}}
  });
  return Response.json({ok:true,team,entries:entries.map(e=>({
    key:e.id,name:e.client||e.cnpj,cnpj:e.cnpj,total:e.total,at:e.createdAt.getTime(),
    author:e.author.name || "Equipe",mine:e.authorId===authorId
  }))},{headers});
}

export async function POST(request:Request) {
  const auth = await access();
  if (auth instanceof Response) return auth;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail(415,"Use JSON.");
  const limit = 2 * 1024 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return fail(413,"Use até 2 MB por reunião.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > limit) return fail(413,"Use até 2 MB por reunião.");
  let meeting;
  try {
    meeting = readMeeting(new TextDecoder().decode(bytes));
  } catch {
    return fail(400,"Confira os dados da reunião.");
  }
  const client = meeting.client.trim(), cnpj = meeting.cnpj.trim();
  if (!client && !cnpj) return fail(400,"Informe o cliente ou o CNPJ.");
  const {id} = await prisma.salesMeeting.create({
    data:{teamId:auth.teamId,authorId:auth.authorId,client,cnpj,total:meeting.products.length,payload:JSON.stringify(meeting)},
    select:{id:true}
  });
  return Response.json({ok:true,id},{status:201,headers});
}

export async function DELETE(request:Request) {
  const auth = await access();
  if (auth instanceof Response) return auth;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return missing();
  const {count} = await prisma.salesMeeting.deleteMany({where:{id,teamId:auth.teamId,authorId:auth.authorId}});
  return count ? Response.json({ok:true},{headers}) : missing();
}
