import { beforeEach, expect, it, vi } from "vitest";
const {upsert,log}=vi.hoisted(()=>({upsert:vi.fn(),log:vi.fn()}));
vi.mock("@/lib/session",()=>({getSessionUser:vi.fn(async()=>({id:"u"}))}));
vi.mock("@/lib/project-context",()=>({getCurrentProject:vi.fn(async()=>({id:"p"}))}));
vi.mock("@/lib/prisma",()=>({prisma:{productReview:{upsert},webhookLog:{create:log}}}));
vi.mock("@/lib/ml-lookup",()=>({executeMlLookup:vi.fn(async()=>({}))}));
import { POST } from "@/app/api/curation/products/process/route";
beforeEach(()=>{upsert.mockReset();upsert.mockImplementation(async(args)=>({id:"product",...args.create,candidates:[]}));log.mockResolvedValue({});});
it("mantém hífens e zeros do SKU e vínculo preparados com IA até a persistência",async()=>{
  const response=await POST(new Request("http://localhost/api/curation/products/process",{method:"POST",body:JSON.stringify({projectId:"p",preserveSkus:true,row:{"Tipo de Produto":"Variação","Código SKU":"0001-A","SKU do pai":"0000-PAI","Nome do Produto":"Cor:Azul",Custo:"12.50"}})}));
  expect(response.status).toBe(200);
  expect(upsert.mock.calls[0][0].create).toMatchObject({sku:"0001-A",parentSku:"0000-PAI",cost:12.5});
});
it("não cadastra no projeto errado quando a seleção muda em outra aba",async()=>{
  const response=await POST(new Request("http://localhost/api/curation/products/process",{method:"POST",body:JSON.stringify({projectId:"outro",row:{}})}));
  expect(response.status).toBe(409);
  expect(upsert).not.toHaveBeenCalled();
});
it("persiste decimais canônicos com três casas sem interpretá-los como milhar",async()=>{
  await POST(new Request("http://localhost/api/curation/products/process",{method:"POST",body:JSON.stringify({projectId:"p",preserveSkus:true,numericFormat:"decimal",row:{"Tipo de Produto":"Variação","Código SKU":"0001-A","SKU do pai":"PAI","Nome do Produto":"Cor:Azul",Custo:"0.125","Preço":"1.234"}})}));
  expect(upsert.mock.calls[0][0].create).toMatchObject({cost:0.125,price:1.234});
});
