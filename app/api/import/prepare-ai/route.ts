import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { AiSpreadsheetError, organizeSpreadsheetWithAi } from "@/lib/ai-spreadsheet";

export const runtime="nodejs";
export const maxDuration=300;
const active=new Map<string,number>();

export async function POST(request:Request) {
  const user=await getSessionUser();
  if(!user) return NextResponse.json({ok:false,error:"Entre na sua conta para organizar produtos."},{status:401});
  const project=await getCurrentProject(user);
  if(!project) return NextResponse.json({ok:false,error:"Selecione um projeto antes de preparar os produtos."},{status:400});
  let payload:{text?:unknown;format?:unknown;projectId?:unknown};
  try {
    const body=await request.text();
    if(body.length>1_000_000) return NextResponse.json({ok:false,error:"Envie um arquivo menor (até 150.000 caracteres)."},{status:413});
    payload=JSON.parse(body);
    if(!payload || typeof payload!=="object" || typeof payload.text!=="string" || (payload.format!==undefined && payload.format!=="csv" && payload.format!=="text")) throw new Error("invalid");
  } catch { return NextResponse.json({ok:false,error:"Envie o texto dos produtos ou um CSV válido."},{status:400}); }
  if(payload.projectId!==undefined && payload.projectId!==project.id) return NextResponse.json({ok:false,error:"O projeto selecionado mudou. Atualize a página antes de continuar."},{status:409});
  const now=Date.now();
  if(now-(active.get(user.id)??0)<600_000) return NextResponse.json({ok:false,error:"Já existe uma preparação em andamento. Aguarde a conclusão."},{status:409});
  active.set(user.id,now);
  try {
    const preview=await organizeSpreadsheetWithAi(payload.text as string,payload.format==="csv"?"csv":"text");
    return NextResponse.json({ok:true,...preview},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    return NextResponse.json({ok:false,error:error instanceof AiSpreadsheetError?error.message:"Não foi possível preparar os produtos. Tente novamente."},{status:error instanceof AiSpreadsheetError?error.status:500});
  } finally {if(active.get(user.id)===now) active.delete(user.id);}
}
