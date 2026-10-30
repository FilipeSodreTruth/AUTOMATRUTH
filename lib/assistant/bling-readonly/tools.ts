import {z} from 'zod';
import {getReadonlyBlingStatus} from './auth';
import {readBlingJson,type ReadonlyOptions} from './client';
import type {AssistantContext} from '../access';
const id=z.string().regex(/^[1-9]\d{0,29}$/);const text=z.string().trim().min(1).max(200);const date=z.iso.date();
const pagination={pagina:z.number().int().min(1).max(1000000).optional(),limite:z.number().int().min(1).max(100).optional()};
const range={dataInicial:date.optional(),dataFinal:date.optional()};
const product=z.object({...pagination,criterio:z.number().int().min(1).max(5).optional().describe('Critério de listagem: 1 Últimos incluídos (padrão); 2 Ativos; 3 Inativos; 4 Excluídos; 5 Todos.'),tipo:z.enum(['T','P','S','E','PS','C','V']).optional().describe('Tipo: T Todos (padrão); P Produtos; S Serviços; E Composições; PS Produtos simples; C Com variações; V Variações.'),nome:text.optional(),codigos:z.array(text).min(1).max(100).optional().describe('SKUs exatos dos próprios registros retornados; não é prefixo nem código de um registro relacionado. Filtros são combinados: o SKU do pai não seleciona suas filhas. Para relacionamentos, confira parentId nos dados e cruze com o ID do pai.'),gtins:z.array(z.string().regex(/^\d{1,14}$/)).min(1).max(100).optional()}).strict();
type Definition={name:string;scope:string;path:string;schema:z.ZodObject<any>;detail?:boolean;cardinality?:'children';idsMeaning?:string;singleton?:boolean;description:string};
export const readonlyBlingRegistry:Definition[]=[];
const registry=readonlyBlingRegistry;
function area(name:string,path:string,scope:string,filters:Record<string,z.ZodType>={}){registry.push({name:`bling_read_list_${name}`,scope,path,schema:z.object({...pagination,...filters}).strict(),description:`Consulta uma página de ${name}. Retorna paginação parcial; não representa o total.`},{name:`bling_read_get_${name.replace(/s$/,'')}`,scope,path,schema:z.object({id}).strict(),detail:true,description:`Consulta o detalhe de ${name} pelo ID, sem alterações.`});}
area('products','/produtos','98309');registry[0].schema=product;
registry.push({name:'bling_read_product_variations',cardinality:'children',idsMeaning:'IDs de produtos pai; retorna registros das variações filhas.',scope:'98309',path:'/produtos/variacoes',schema:z.object({id}).strict(),detail:true,description:'Consulta variações do produto pai.'});
registry.push({name:'bling_read_stock_balances',scope:'98314',path:'/estoques/saldos',schema:z.object({idsProdutos:z.array(id).min(1).max(100)}).strict(),singleton:true,description:'Consulta saldos dos IDs de produtos informados.'});
area('contacts','/contatos','98308',{pesquisa:text.optional(),criterio:z.number().int().min(1).max(4).optional()});
area('sales_orders','/pedidos/vendas','98310',range);area('purchase_orders','/pedidos/compras','575904',range);area('proposals','/propostas-comerciais','393720',range);area('invoices','/nfe','98313',{dataEmissaoInicial:date.optional(),dataEmissaoFinal:date.optional(),situacao:z.number().int().min(1).max(11).optional(),tipo:z.enum(['0','1']).optional()});area('payables','/contas/pagar','104142',{situacao:z.number().int().min(1).max(5).optional()});area('receivables','/contas/receber','104163',range);area('product_categories','/categorias/produtos','363953167');area('financial_categories','/categorias/receitas-despesas','875116881');
area('accounting_accounts','/contas-contabeis','875116885');
area('service_invoices','/nfse','101584',{dataEmissaoInicial:date.optional(),dataEmissaoFinal:date.optional()});
registry.push({name:'bling_read_get_bordero',scope:'1563512',path:'/borderos',schema:z.object({id}).strict(),detail:true,description:'Consulta detalhe de um borderô pelo ID.'});
registry.push({name:'bling_read_list_cash_entries',scope:'98315',path:'/caixas',schema:z.object({pagina:pagination.pagina,...range}).strict(),description:'Consulta uma página de lançamentos de caixas e bancos; não representa o total.'});
registry.push({name:'bling_read_list_incoming_invoices',scope:'107041',path:'/nfe',schema:z.object({...pagination}).strict(),description:'Consulta uma página de notas fiscais de entrada; não representa o total.'});
registry.push({name:'bling_read_company',scope:'13645013013',path:'/empresas/me/dados-basicos',schema:z.object({}).strict(),singleton:true,description:'Consulta dados básicos da empresa conectada.'});
export async function createReadonlyBlingTools(context:AssistantContext,options:ReadonlyOptions={}){
 const initial=await getReadonlyBlingStatus(context);if(!initial.configured)return null;
 const allowed=registry.filter(d=>initial.connected&&initial.grantedScopes.includes(d.scope));
 let closed=false;const controller=new AbortController();
 async function callRaw(name:string,input:Record<string,unknown>,callOptions:{signal?:AbortSignal}={}){
  if(closed)throw new Error('Sessão encerrada.');const definition=allowed.find(d=>d.name===name);if(!definition)throw new Error('Ferramenta não permitida.');
  const args=definition.schema.parse(input) as Record<string,unknown>;
  const status=await getReadonlyBlingStatus(context);if(!status.configured||!status.connected||!status.grantedScopes.includes(definition.scope))throw new Error('Escopo indisponível.');
  const query={...args};if(name==='bling_read_list_incoming_invoices')query.tipo='0';delete query.id;for(const key of ['codigos','gtins','idsProdutos'])if(query[key]!==undefined){query[`${key}[]`]=query[key];delete query[key];}
  const body=await readBlingJson(context,`${definition.path}${definition.detail?`/${args.id}`:''}`,query,{...options,signal:AbortSignal.any([controller.signal,...(options.signal?[options.signal]:[]),...(callOptions.signal?[callOptions.signal]:[])])});
  // This endpoint has been observed ignoring limite; never infer its pagination or total.
  if(name==='bling_read_list_financial_categories'){
   if(!Array.isArray(body.data))throw new Error('Página inválida.');
   return {...body,data:body.data.slice(0,Number(args.limite??100)),pagination:{page:args.pagina??1,limit:args.limite??100,hasMore:null,total:null,verified:false},complete:false,warning:'O Bling pode ignorar a paginação de categorias financeiras. Exibimos somente o limite solicitado; este recorte não confirma total, ausência ou fim da lista.'};
  }
  if(name==='bling_read_list_products'&&(body.error||body.errors||body.success===false||body.complete===false||body.incomplete===true||body.partial===true||(Array.isArray(body.data)&&body.data.length<Number(args.limite??100)&&(body.pagination?.hasMore===true||body.meta?.hasMore===true))))throw new Error('Página de produtos incompleta.');
  if(!definition.detail&&!definition.singleton){if(!Array.isArray(body.data)||body.data.length>Number(args.limite??100))throw new Error('Página inválida.');return {...body,pagination:{page:args.pagina??1,limit:args.limite??100,hasMore:body.data.length===Number(args.limite??100),total:null},complete:false,scope:'Uma página; use contagem para total.'};}return body;
 }
 return {tools:allowed.map(d=>({name:d.name,description:d.description,inputSchema:z.toJSONSchema(d.schema) as {type:'object'},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}})),callRaw,call:callRaw,close:async()=>{closed=true;controller.abort();}};
}
