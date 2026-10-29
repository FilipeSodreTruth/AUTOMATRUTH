import { requireAssistantAccess } from './access';
export class AssistantHttpError extends Error { constructor(readonly status:number,message:string){super(message);} }
export async function assistantRoute(request:Request, mutation:boolean, action:(context:{projectId:string;userId:string})=>Promise<Response>){
 try {
  const url=new URL(request.url),projectId=url.searchParams.get('projectId');
  if(!projectId)throw new AssistantHttpError(400,'Projeto obrigatório.');
  if(mutation && ((request.headers.get('origin') && request.headers.get('origin')!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site'))throw new AssistantHttpError(403,'Origem não permitida.');
  const {context}=await requireAssistantAccess(projectId);return await action(context);
 }catch(error){const status=error instanceof Error && 'status' in error && typeof error.status==='number'?error.status:500;return Response.json({error:status<500 && error instanceof Error?error.message:'Não foi possível concluir a operação.'},{status});}
}
export async function jsonBody(request:Request){if(Number(request.headers.get('content-length')||0)>1000000)throw new AssistantHttpError(413,'Dados excedem o limite.');try{return await request.json();}catch{throw new AssistantHttpError(400,'Dados inválidos.');}}
export function requestKey(value:unknown):string{if(typeof value!=='string'||!value.trim()||value.length>100)throw new AssistantHttpError(400,'Chave da operação obrigatória.');return value;}
