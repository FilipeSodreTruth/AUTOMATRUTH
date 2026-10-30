import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/session",()=>({getSessionUser:vi.fn()}));
vi.mock("@/lib/project-context",()=>({getCurrentProject:vi.fn()}));
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { POST } from "@/app/api/import/prepare-ai/route";
import { AI_SPREADSHEET_COLUMNS } from "@/lib/ai-spreadsheet-contract";
const request=(payload:unknown)=>new Request("http://localhost/api/import/prepare-ai",{method:"POST",body:JSON.stringify(payload)});
beforeEach(()=>{
  vi.mocked(getSessionUser).mockResolvedValue({id:"u1"} as never);
  vi.mocked(getCurrentProject).mockResolvedValue({id:"p1"} as never);
  vi.stubEnv("AI_API_KEY","test-key");
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.clearAllMocks();});
it("exige sessão e projeto atual antes de consumir IA",async()=>{
  vi.mocked(getSessionUser).mockResolvedValue(null);
  expect((await POST(request({text:"Produto"}))).status).toBe(401);
  vi.mocked(getSessionUser).mockResolvedValue({id:"u1"} as never);
  vi.mocked(getCurrentProject).mockResolvedValue(null);
  expect((await POST(request({text:"Produto"}))).status).toBe(400);
});
it("recusa projeto divergente e entrada inválida",async()=>{
  expect((await POST(request({projectId:"outro",text:"Produto"}))).status).toBe(409);
  expect((await POST(request({text:123}))).status).toBe(400);
  expect((await POST(request({text:""}))).status).toBe(400);
});
it("entrega somente a prévia canônica e seus avisos",async()=>{
  const row={...Object.fromEntries(AI_SPREADSHEET_COLUMNS.map(c=>[c,""])),"Tipo de Produto":"Produto Simples","Código SKU":"0001-A","Nome do Produto":"Produto",Custo:"12.5"};
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:JSON.stringify({rows:[{sourceRow:1,...row}],warnings:[]})}}],usage:{cost:0.001}}))));
  const response=await POST(request({projectId:"p1",text:"SKU;Nome;Custo\n0001-A;Produto;12,50",format:"csv"}));
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).toMatchObject({ok:true,rows:[row],model:"openai/gpt-6-luna"});
  expect(JSON.stringify(body)).not.toContain("test-key");
});
it("transforma falha do provedor em erro legível e libera nova tentativa",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("private details",{status:429})));
  const response=await POST(request({text:"SKU A: Produto",format:"text"}));
  expect(response.status).toBe(429);
  expect((await response.json()).error).toMatch(/ocupada|limite/);
  expect((await POST(request({text:"SKU A: Produto"}))).status).toBe(429);
});
