import { openPriceRequests, pendingPrice } from "@/lib/client-price-requests";
import { it, expect } from "vitest";
import { prisma } from "@/lib/prisma";
import { decidePrices, priceResponse } from "@/lib/portal-price-decisions";
import { portalPrices } from "@/lib/portal-pricing-db";
import { expenseTotal } from "@/lib/portal-pricing";

it("mantém o pedido durante o recálculo e o encerra só com uma nova proposta da loja", () => {
  const row = { marketplace:"shopee", approvedAt:new Date(10),
    clientDecisions:[{decision:"changes", comment:"Frete", priceCents:9693, createdAt:new Date(11)}] };
  expect(pendingPrice(row)).toEqual({market:"shopee",comment:"Frete",priceCents:9693});
  expect(pendingPrice({...row,approvedAt:new Date(12)})).toBeNull();
  expect(pendingPrice({...row,clientDecisions:[]})).toBeNull();
  expect(pendingPrice({...row,clientDecisions:[{...row.clientDecisions[0],decision:"approved"}]})).toBeNull();
});

const fields = ["price", "price_review"];
const proposal = { market: "shopee", version: "a".repeat(64) };
const request = { productId: "p", proposals: [proposal], decision: "changes", comment: "  Rever frete " };

it("exige propostas distintas e motivo no ajuste, sem receber valores do cliente", () => {
  expect(priceResponse(request)?.comment).toBe("Rever frete");
  for (const bad of [null, {}, { comment: " " }, { decision: "yes" }, { proposals: [] },
    { proposals: [proposal,proposal] }, { proposals: [{...proposal, market: "toString"}] },
    { proposals: [{...proposal, price: 99}] }, { comment: "x".repeat(1001) }]) {
    expect(priceResponse(bad && Object.keys(bad).length ? {...request,...bad} : bad)).toBeNull();
  }
});

it("não soma a parcela fixa do ML duas vezes nem revela despesas ocultas", () => {
  const row = {market:"mercado_livre", price:100, approved:true, type:"", fees:14, fixed:4, shipping:18, extra:2, tax:6};
  expect(expenseTotal(row)).toBe(40);
  expect(expenseTotal({...row,market:"shopee"})).toBe(44);
  expect(expenseTotal({...row,tax:undefined})).toBeUndefined();
});

const local = /^postgresql:\/\/mock@localhost:56379\/precomulti\?host=\/tmp\/precomulti\.\w+$/.test(process.env.DATABASE_URL ?? "");
it.runIf(local)("limita decisões à vitrine autorizada e à versão atual em uma transação por produto", async () => {
  const user = await prisma.user.create({data:{email:crypto.randomUUID()+"@example.invalid",passwordHash:"disabled"}});
  const project = await prisma.project.create({data:{name:"Demo",ownerId:user.id}});
  const projectId = project.id;
  const product = await prisma.productReview.create({data:{projectId,rowId:"1",originalName:"Teste",sku:"A",cost:45}});
  const portal = await prisma.projectPortal.create({data:{projectId,passwordHash:"disabled",pricingFields:fields}});
  const token = {scope:"portal" as const, sub:portal.revision, projectId, exp:2e9};
  for(const marketplace of ["shopee","tiktok"]){
    const data = {projectId,marketplace,productReviewId:product.id,approvedPriceCents:9693};
    await prisma.marketplacePriceApproval.create({data:{...data,approvedById:user.id,inputHash:"i",policyVersion:"1",
      calculationSnapshot:JSON.stringify({...data,costCents:4500,calculation:{marginBps:1500}})}});
  }
  const rows = async (scope = fields) => (await portalPrices(projectId,scope)).get(product.id)!;
  expect((await rows(["price"]))[0].review).toBeUndefined();
  const proposals = (await rows()).map(row=>({market:row.market,version:row.review!.version}));
  const body = {...request,productId:product.id,proposals};
  const send = (data:unknown=body) => decidePrices(portal.key,token,data);
  expect(await decidePrices(portal.key,{...token,projectId:"outro"},body)).toBe(403);
  expect(await decidePrices(portal.key,{...token,sub:"anterior"},body)).toBe(403);
  const where = {projectId};
  await prisma.projectPortal.update({where,data:{pricingFields:["price"]}});
  expect(await send()).toBe(403);
  await prisma.projectPortal.update({where,data:{pricingFields:fields}});
  await prisma.projectPortal.update({where,data:{expiresAt:new Date(0)}});
  expect(await send()).toBe(403);
  await prisma.projectPortal.update({where,data:{expiresAt:null}});
  await prisma.productReview.update({where:{id:product.id},data:{cost:46}});
  expect(await send()).toBe(409);
  await prisma.productReview.update({where:{id:product.id},data:{cost:45}});
  const variant = await prisma.productReview.create({data:{projectId,rowId:"2",originalName:"Azul",sku:"AZ",parentSku:"A",relationType:"variation"}});
  expect(await send()).toBe(409);
  await prisma.productReview.delete({where:{id:variant.id}});
  expect(await send({...body,productId:"outro"})).toBe(409);
  expect(await send({...body,proposals:[proposals[0],{...proposals[1],version:"0".repeat(64)}]})).toBe(409);
  expect(await prisma.portalPriceDecision.count({ where: { approval: { projectId } } })).toBe(0);
  expect((await Promise.all([send(),send()])).sort()).toEqual([200,409]);
  expect(await prisma.portalPriceDecision.count({ where: { approval: { projectId } } })).toBe(2);
  expect((await rows())[0].review).toEqual({version:proposals[0].version,decision:"changes",comment:"Rever frete"});
  expect((await rows(["price"]))[0].review).toBeUndefined();
  const open = () => openPriceRequests([projectId],product.id);
  expect(await open()).toHaveLength(2);
  expect(await openPriceRequests(["outro"])).toHaveLength(0);
  expect(await openPriceRequests([projectId],"outro")).toHaveLength(0);
  const shopee = {projectId,marketplace:"shopee"};
  await prisma.marketplacePriceApproval.updateMany({where:shopee,data:{status:"revoked",invalidatedAt:new Date()}});
  expect(await open()).toHaveLength(2);
  await prisma.marketplacePriceApproval.updateMany({where:shopee,data:{status:"approved",invalidatedAt:null,approvedAt:new Date()}});
  expect((await open()).map(r=>r.market)).toEqual(["tiktok"]);
  await prisma.marketplacePriceApproval.updateMany({where,data:{inputHash:"new",approvedAt:new Date()}});
  expect(await open()).toHaveLength(0);
  expect(await send()).toBe(409);
  const fresh = (await rows())[0];
  expect(fresh.review?.decision).toBeUndefined();
  const next = {...body,decision:"approved",proposals:[{market:fresh.market,version:fresh.review!.version}]};
  expect(await send(next)).toBe(200);
  expect((await rows()).find(r=>r.market===fresh.market)?.review?.decision).toBe("approved");
  await prisma.marketplacePriceApproval.updateMany({where,data:{invalidatedAt:new Date()}});
  expect(await send()).toBe(409);
  expect(await rows()).toBeUndefined();
});
