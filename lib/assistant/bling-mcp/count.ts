import { countBlingProducts, type CountArgs, type BlingCatalogCount } from '../catalog-count';
import type { AssistantContext } from '../access';
import type { createOfficialProductReader } from './products';
type Reader=NonNullable<ReturnType<typeof createOfficialProductReader>>;
export async function countOfficialProducts(context:AssistantContext,args:CountArgs={},reader:Reader,options:{signal?:AbortSignal}={}):Promise<BlingCatalogCount & {method?:string;components?:Record<string,BlingCatalogCount>}>{
 const criterion=args.criterion??1,type=args.type??'P';
 const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(45000)]);
 const readPage=(page:number,criterion:number,type:string)=>reader.page(page,criterion,type,{},true,{signal});
 const primary=await countBlingProducts(context,args,{signal,readPage});
 // Only the observed official omission warning authorizes this alternate method.
 // Other failures remain failures; never turn connectivity/shape errors into sums.
 if(criterion!==5||primary.complete||!reader.hasOmission(5,type))return primary;
 const components:Record<string,BlingCatalogCount>={};let pagesChecked=primary.pagesChecked;
 for(const [name,criterion] of [['active',2],['inactive',3],['excluded',4]] as const){
  if(signal.aborted)break;
  if(Object.keys(components).length)await new Promise(resolve=>setTimeout(resolve,400));
  const component=await countBlingProducts(context,{criterion,type},{signal,readPage});
  components[name]=component;pagesChecked+=component.pagesChecked;
  if(!component.complete)break;
 }
 const complete=Object.keys(components).length===3&&Object.values(components).every(c=>c.complete&&c.total!==null)&&!reader.hasStatusOverlap(type)&&!signal.aborted;
 return {...primary,total:complete?Object.values(components).reduce((sum,c)=>sum+c.total!,0):null,complete,pagesChecked,method:'sum_disjoint_statuses',components,
 scope:`Catálogo da conta MCP oficial; todos os estados, apurados pela soma de ativos, inativos e excluídos no mesmo tipo (${type}).`,
 ...(complete?{error:undefined}:{error:'A listagem oficial omitiu registros e não foi possível verificar todas as parcelas de situação sem sobreposição.'})};
}
