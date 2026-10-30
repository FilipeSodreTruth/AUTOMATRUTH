export const OFFICIAL_ENDPOINT='https://mcp.bling.com.br/mcp';
export const READ_OPERATIONS = new Set(['getCompanyBasicData','getContact','getNfe','getProduct','getProposal','getPurchaseOrder','getSalesOrder','getStockBalance','listAccountPayables','listAccountReceivables','listContacts','listLogistics','listNfces','listNfes','listProductCategories','listProductGroups','listProductSuppliers','listProductVariations','listProducts','listProposals','listPurchaseOrders','listSalesOrders','listStatusModuleActions','listStatusModuleTransitions','listStatusModules','listWarehouses']);
export type ReadSchema=Record<string,any>;
const forbidden=new Set(['__proto__','prototype','constructor','method','path','url','uri','body','action','operation','endpoint','headers']);
export function validateReadArguments(schema:ReadSchema,value:unknown,depth=0):boolean {
 if(depth>10||!schema||typeof schema!=='object'||schema.$ref||schema.oneOf||schema.anyOf||schema.allOf||schema.not)return false;
 if(schema.enum && (!Array.isArray(schema.enum)||!schema.enum.some((v:unknown)=>JSON.stringify(v)===JSON.stringify(value))))return false;
 if(schema.const!==undefined && JSON.stringify(schema.const)!==JSON.stringify(value))return false;
 switch(schema.type){
 case 'object':{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const props=schema.properties??{};
  if(Object.keys(value).length>100)return false;
  if(Array.isArray(schema.required)&&schema.required.some((key:string)=>!Object.hasOwn(value,key)))return false;
  return Object.entries(value).every(([key,item])=>!forbidden.has(key.toLowerCase())&&Object.hasOwn(props,key)&&validateReadArguments(props[key],item,depth+1));
 }
 case 'array':return Array.isArray(value)&&value.length<=100&&(!Number.isFinite(schema.minItems)||value.length>=schema.minItems)&&(!Number.isFinite(schema.maxItems)||value.length<=schema.maxItems)&&value.every(item=>validateReadArguments(schema.items,item,depth+1));
 case 'integer':case 'number':return typeof value==='number'&&Number.isFinite(value)&&(schema.type!=='integer'||Number.isSafeInteger(value))&&(!Number.isFinite(schema.minimum)||value>=schema.minimum)&&(!Number.isFinite(schema.maximum)||value<=schema.maximum);
 case 'string':return typeof value==='string'&&value.length<=2000&&(!Number.isFinite(schema.minLength)||value.length>=schema.minLength)&&(!Number.isFinite(schema.maxLength)||value.length<=schema.maxLength)&&(!schema.pattern||safePattern(schema.pattern,value));
 case 'boolean':return typeof value==='boolean';
 case 'null':return value===null;
 default:return false;
 }
}
function safePattern(pattern:unknown,value:string){if(typeof pattern!=='string'||pattern.length>200)return false;try{return new RegExp(pattern).test(value);}catch{return false;}}
export async function assertReadOnlyRequest(input:RequestInfo|URL,init:RequestInit|undefined,schemas:Map<string,ReadSchema>,signal?:AbortSignal){
 const url=input instanceof Request?input.url:String(input);
 if(url!==OFFICIAL_ENDPOINT)throw new Error('Destino MCP não permitido.');
 const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
 if(method==='GET'){
  if(init?.body || (input instanceof Request && input.body))throw new Error('Requisição MCP não permitida.');
  return;
 }
 if(method!=='POST')throw new Error('Método MCP não permitido.');
 let body:unknown=init?.body;
 if(body===undefined&&input instanceof Request){
  const length=input.headers.get('content-length');if(length&&Number(length)>16000)throw new Error('Limite MCP.');
  const reader=input.clone().body?.getReader();if(!reader)throw new Error('RPC MCP inválido.');
  const onAbort=()=>{void reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)onAbort();
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>16000)throw new Error('Limite MCP.');chunks.push(part.value);}}finally{signal?.removeEventListener('abort',onAbort);void reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}body=new TextDecoder().decode(bytes);
 }
 if(typeof body!=='string'||new TextEncoder().encode(body).byteLength>16000)throw new Error('RPC MCP inválido.');
 const rpc=JSON.parse(body);
 if(!rpc||typeof rpc!=='object'||Array.isArray(rpc)||rpc.jsonrpc!=='2.0'||Object.keys(rpc).some(k=>!['jsonrpc','id','method','params'].includes(k)))throw new Error('RPC MCP inválido.');
 if(['initialize','ping','notifications/initialized','notifications/cancelled','tools/list'].includes(rpc.method))return;
 if(rpc.method!=='tools/call'||!rpc.params||Object.keys(rpc.params).some(k=>!['name','arguments'].includes(k)))throw new Error('RPC MCP não permitido.');
 const name=rpc.params.name,schema=schemas.get(name);
 if(!READ_OPERATIONS.has(name)||!schema||!validateReadArguments(schema,rpc.params.arguments??{}))throw new Error('Consulta MCP não permitida.');
}
