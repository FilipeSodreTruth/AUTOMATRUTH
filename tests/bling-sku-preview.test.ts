import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/projects/[id]/bling-prices/sku/route";

const api = vi.hoisted(() => ({
  item: vi.fn(), config: vi.fn(), duplicate: vi.fn(), update: vi.fn(), access: vi.fn(),
  channel: vi.fn(), product: vi.fn(), link: vi.fn(), expire: vi.fn(), client: vi.fn()
}));
vi.mock("@/lib/prisma", () => {
  const db = {
    blingPricePushItem: { findFirst: api.item },
    blingPricePushBatch: { updateMany: api.expire },
    projectMarketplaceConfig: { findUnique: api.config },
    productReview: { findFirst: api.duplicate, updateMany: api.update },
    project: {findUnique: async () => ({id:"p", ownerId:"u", erp:"bling", archivedAt:null})}
  };
  return {prisma:{...db, $transaction:(fn:Function)=>fn(db)}};
});
vi.mock("@/lib/session",()=>({getSessionUser:async()=>({id:"u"}),isCliente:api.client}));
vi.mock("@/lib/project-context",()=>({ensureProjectAccess:api.access}));
vi.mock("@/lib/bling-product-stores",()=>({listBlingSalesChannels:api.channel,findBlingProductStore:api.link}));
vi.mock("@/lib/bling-products",()=>({findBlingProductIdByCode:api.product}));

const confirmation = {productId:"55",bindingId:"60",code:"MLB123456"};
const call = (confirm?: typeof confirmation) => POST(new Request("http://localhost",{method:"POST",
  body:JSON.stringify({itemId:"i",sku:"AA",confirm})}),{params:Promise.resolve({id:"p"})});
const item = { batchId:"b",productReviewId:"r",productReview:{id:"r",sku:"AA",blingProductId:null,projectId:"p"},
  batch:{blingStoreId:"77"} };
beforeEach(()=>{
  vi.resetAllMocks();
  api.access.mockResolvedValue(true);
  api.item.mockResolvedValue(item);
  api.config.mockResolvedValue({blingStoreId:"77"});
  api.channel.mockResolvedValue([{id:"77",situacao:1}]);
  api.product.mockResolvedValue(55);
  api.link.mockResolvedValue({status:"found",binding:{id:"60",codigo:"MLB123456"}});
  api.update.mockResolvedValue({count:1});
  api.expire.mockResolvedValue({count:1});
});

it("confere sem gravar e só associa o ID local após confirmar o mesmo anúncio",async()=>{
  const res=await call();
  expect(await res.json()).toMatchObject({ok:true,match:confirmation});
  expect(api.item.mock.calls[0][0].where.batch).toMatchObject({projectId:"p",marketplace:"mercado_livre",status:"preview",requestedById:"u"});
  expect(api.update).not.toHaveBeenCalled();
  expect(api.link).toHaveBeenCalledWith("p",55,77);
  expect((await call(confirmation)).status).toBe(200);
  expect(api.update).toHaveBeenCalledWith({where:{id:"r",projectId:"p",sku:"AA",blingProductId:null},data:{blingProductId:"55"}});
  expect(api.expire).toHaveBeenCalledOnce();
});
it.each(["sem acesso","cliente","lote vencido","canal trocado","permissão","sem canal","sem SKU","duplicado","sem vínculo","outra loja","anúncio mudou","concorrência"])("bloqueia antes da associação em caso de %s",async caso=>{
  if(caso==="sem acesso") api.access.mockResolvedValue(false);
  if(caso==="cliente") api.client.mockReturnValue(true);
  if(caso==="lote vencido") api.item.mockResolvedValue(null);
  if(caso==="canal trocado") api.config.mockResolvedValue({blingStoreId:"9"});
  if(caso==="permissão") api.channel.mockRejectedValue(new Error("Sem permissão para listar canais"));
  if(caso==="sem canal") api.channel.mockResolvedValue([]);
  if(caso==="sem SKU") api.product.mockResolvedValue(null);
  if(caso==="duplicado") api.duplicate.mockResolvedValue({id:"outra"});
  if(caso==="sem vínculo") api.link.mockResolvedValue({status:"ambiguous"});
  if(caso==="outra loja") api.link.mockResolvedValue({status:"found",binding:{id:"60",codigo:"outro"}});
  if(caso==="anúncio mudou") api.link.mockResolvedValue({status:"found",binding:{id:"60",codigo:"MLB999"}});
  if(caso==="concorrência") api.expire.mockResolvedValue({count:0});
  expect((await call(confirmation)).ok).toBe(false);
  expect(api.update).not.toHaveBeenCalled();
});
