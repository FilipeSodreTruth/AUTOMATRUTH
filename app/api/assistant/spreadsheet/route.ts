import { assistantRoute,jsonBody } from '@/lib/assistant/http';
import * as store from '@/lib/assistant/store';
import {parseAssistantSpreadsheet} from '@/lib/assistant/spreadsheet';
import {AssistantHttpError} from '@/lib/assistant/http';
export const POST=(r:Request)=>assistantRoute(r,true,async()=>{if(Number(r.headers.get('content-length')||0)>5300000)throw new AssistantHttpError(413,'Arquivo excede 5 MB.');const data=await r.formData(),file=data.get('file');if(!file||typeof file==='string'||file.size>5*1024*1024)throw new AssistantHttpError(400,'Envie um arquivo CSV ou XLSX de até 5 MB.');try{return Response.json(await parseAssistantSpreadsheet(Buffer.from(await file.arrayBuffer()),file.name));}catch{throw new AssistantHttpError(400,'Planilha inválida ou acima dos limites.');}});
