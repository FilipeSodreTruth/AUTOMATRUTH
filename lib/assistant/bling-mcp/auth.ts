import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readOAuthJson } from './oauth-response';
import { prisma } from '@/lib/prisma';
import type { AssistantContext } from '../access';

const issuer = 'https://mcp.bling.com.br';
const resource = `${issuer}/mcp`;
type Pending = { clientId: string; state: string; verifier: string; userId: string; redirectUri: string; expiresAt: number };
type Credentials = { requestedScope?: 'bling:read'; grantedScope?: 'bling:read' | null; clientId?: string; pending?: Pending; accessToken?: string; refreshToken?: string; expiresAt?: number; connectedAt?: string; needsReconnect?: boolean };
const table = () => prisma.projectBlingMcpConnection;
function failure(): never { throw new Error('Conexão oficial do Bling indisponível. Conecte novamente.'); }
function key() {
 const secret=process.env.BLING_MCP_ENCRYPTION_SECRET || process.env.AUTH_SECRET;
 if (!secret) return failure();
 return createHash('sha256').update(`bling-mcp:v1:${secret}`).digest();
}
function encrypt(projectId:string, value:Credentials) {
 const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key(),iv);
 cipher.setAAD(Buffer.from(`bling-mcp:v1:${projectId}`));
 return ['v1',iv.toString('base64url'),Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]).toString('base64url'),cipher.getAuthTag().toString('base64url')].join('.');
}
function decrypt(projectId:string, value:string):Credentials {
 try { const [version,iv,body,tag]=value.split('.'); if(version!=='v1') return failure(); const cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url')); cipher.setAAD(Buffer.from(`bling-mcp:v1:${projectId}`)); cipher.setAuthTag(Buffer.from(tag,'base64url')); return JSON.parse(Buffer.concat([cipher.update(Buffer.from(body,'base64url')),cipher.final()]).toString()); } catch { return failure(); }
}
async function ensure(c:AssistantContext) {
 await table().upsert({where:{projectId:c.projectId},create:{projectId:c.projectId,credentials:encrypt(c.projectId,{}),revision:0,lockToken:null,lockExpiresAt:null},update:{}});
}
async function locked<T>(c:AssistantContext, action:(credentials:Credentials, save:(value:Credentials)=>Promise<void>, consume:(value:Credentials)=>Promise<void>)=>Promise<T>):Promise<T> {
 await ensure(c);
 const row=await table().findUnique({where:{projectId:c.projectId}}); if(!row) return failure();
 const revision=row.revision, token=randomBytes(24).toString('base64url');
 const obtained=await table().updateMany({where:{projectId:c.projectId,revision,OR:[{lockToken:null},{lockExpiresAt:{lt:new Date()}}]},data:{lockToken:token,lockExpiresAt:new Date(Date.now()+60000)}});
 if(obtained.count!==1) return failure();
 let saved=false;
 try { return await action(decrypt(c.projectId,row.credentials),async value=>{
  const result=await table().updateMany({where:{projectId:c.projectId,revision,lockToken:token},data:{credentials:encrypt(c.projectId,value),revision:{increment:1},lockToken:null,lockExpiresAt:null}});
  if(result.count!==1) return failure(); saved=true;
 }, async value=>{
 const result=await table().updateMany({where:{projectId:c.projectId,revision,lockToken:token},data:{credentials:encrypt(c.projectId,value)}});
 if(result.count!==1) return failure();
 }); } finally { if(!saved) await table().updateMany({where:{projectId:c.projectId,revision,lockToken:token},data:{lockToken:null,lockExpiresAt:null}}); }
}
async function json(url:string, body:URLSearchParams|Record<string,unknown>, signal?:AbortSignal) {
 try {
  const deadline=signal ? AbortSignal.any([signal,AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000);
  const response=await fetch(url,{method:'POST',redirect:'error',headers:{'content-type':body instanceof URLSearchParams?'application/x-www-form-urlencoded':'application/json',accept:'application/json'},body:body instanceof URLSearchParams?body:JSON.stringify(body),signal:deadline});
  if(!response.ok) return failure();
  return await readOAuthJson(response,deadline) as any;
 } catch { return failure(); }
}
function redirect(origin:string,projectId:string) {
 const configured=process.env.APP_BASE_URL;
 if((configured && new URL(configured).origin!==origin) || (!configured && process.env.NODE_ENV==='production')) return failure();
 const url=new URL(origin); if(url.origin!==origin || (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) return failure();
 return `${origin}/api/assistant/bling-mcp/callback?projectId=${encodeURIComponent(projectId)}`;
}
function tokens(value:any, previous:Credentials):Credentials {
 if(typeof value.access_token!=='string' || !value.access_token || value.access_token.length>16000 || !Number.isFinite(value.expires_in) || value.expires_in<=0 || String(value.token_type).toLowerCase()!=='bearer') return failure();
 if(value.scope!==undefined && (typeof value.scope!=='string' || value.scope.trim()!=='bling:read')) return failure();
 if(value.refresh_token!==undefined && (typeof value.refresh_token!=='string' || !value.refresh_token)) return failure();
 return {requestedScope:'bling:read',grantedScope:value.scope===undefined ? null : 'bling:read',clientId:previous.clientId,accessToken:value.access_token,refreshToken:value.refresh_token ?? previous.refreshToken,expiresAt:Date.now()+value.expires_in*1000,connectedAt:previous.connectedAt ?? new Date().toISOString(),needsReconnect:false};
}
export async function startOfficialBlingConnection(c:AssistantContext, origin:string):Promise<{authorizationUrl:string}> {
 const redirectUri=redirect(origin,c.projectId);
 return locked(c,async (credentials,save)=>{
  const registered=await json(`${issuer}/register`,{client_name:'Assistente de consulta',redirect_uris:[redirectUri],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope:'bling:read'});
  if(typeof registered.client_id!=='string' || !registered.client_id) return failure();
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url');
  await save({...credentials,requestedScope:'bling:read',pending:{clientId:registered.client_id,state,verifier,userId:c.userId,redirectUri,expiresAt:Date.now()+600000}});
  const url=new URL(`${issuer}/authorize`); url.search=new URLSearchParams({response_type:'code',client_id:registered.client_id,redirect_uri:redirectUri,scope:'bling:read',resource,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
  return {authorizationUrl:url.toString()};
 });
}
export async function finishOfficialBlingConnection(c:AssistantContext,input:{state:string;code:string;origin:string}):Promise<void> {
 await locked(c,async (credentials,save,consume)=>{
  const p=credentials.pending;
  if(!p || p.userId!==c.userId || p.expiresAt<Date.now() || p.redirectUri!==redirect(input.origin,c.projectId) || !input.code || input.code.length>8192 || Buffer.byteLength(input.state)!==Buffer.byteLength(p.state) || !timingSafeEqual(Buffer.from(input.state),Buffer.from(p.state))) return failure();
  await consume({...credentials,pending:undefined});
  const value=await json(`${issuer}/token`,new URLSearchParams({grant_type:'authorization_code',code:input.code,client_id:p.clientId,redirect_uri:p.redirectUri,code_verifier:p.verifier,resource}));
  await save(tokens(value,{clientId:p.clientId}));
 });
}
export async function disconnectOfficialBling(c:AssistantContext):Promise<void> {
 await ensure(c);
 await table().updateMany({where:{projectId:c.projectId},data:{credentials:encrypt(c.projectId,{}),revision:{increment:1},lockToken:null,lockExpiresAt:null}});
}
export async function getOfficialBlingStatus(c:AssistantContext) {
 const row=await table().findUnique({where:{projectId:c.projectId}}); const v=row?decrypt(c.projectId,row.credentials):{};
 return {connected:!!v.accessToken,needsReconnect:!!v.needsReconnect || (!!v.accessToken && (v.expiresAt??0)<=Date.now() && !v.refreshToken),connectedAt:v.connectedAt??null,requestedScope:'bling:read' as const,grantedScope:v.grantedScope??null,authorizationScopeVerified:!!v.accessToken && v.grantedScope==='bling:read'};
}
export async function getOfficialBlingAccess(c:AssistantContext,options?:{signal?:AbortSignal;forceRefresh?:boolean}):Promise<string|null> {
 const row=await table().findUnique({where:{projectId:c.projectId}}); if(!row) return null; const v=decrypt(c.projectId,row.credentials);
 if(!v.accessToken) return null; if(v.needsReconnect) return failure(); if(!options?.forceRefresh && (v.expiresAt??0)>Date.now()+60000) return v.accessToken;
 return locked(c,async (current,save)=>{
  if(!current.accessToken) return null;
  if(current.needsReconnect || !current.refreshToken || !current.clientId) return failure();
  if(!options?.forceRefresh && (current.expiresAt??0)>Date.now()+60000) return current.accessToken;
  try { const next=tokens(await json(`${issuer}/token`,new URLSearchParams({grant_type:'refresh_token',refresh_token:current.refreshToken,client_id:current.clientId,resource,scope:'bling:read'}),options?.signal),current); await save(next); return next.accessToken!; }
  catch { await save({...current,needsReconnect:true}); return failure(); }
 });
}
