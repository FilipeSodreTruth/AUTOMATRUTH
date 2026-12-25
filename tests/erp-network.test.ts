import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { blingFetch } from "@/lib/bling-client";
import { olistFetch } from "@/lib/olist-client";
import { upsertBlingProduct } from "@/lib/bling-products";
import { findBlingProductStore, listBlingSalesChannels } from "@/lib/bling-product-stores";

vi.mock("@/lib/prisma", () => {
  const app = { findUnique: async () => ({ accessToken: "test", refreshToken: "test", expiresAt: new Date("2099-01-01") }) };
  return { prisma: { projectBlingApp: app, projectOlistApp: app, webhookLog: { create: async () => ({}) } } };
});

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

for (const [name,client] of [["Bling",blingFetch],["Olist",olistFetch]] as const) {
  it.each(["rede","504","corpo"])(name + " não repete escrita sem confirmação por %s", async failure => {
    const f = vi.fn(async () => {
      if (failure === "rede") throw new TypeError("rede");
      if (failure === "corpo") return { text: async () => {throw new Error("conexão interrompida");} };
      return new Response("timeout", {status:504});
    });
    vi.stubGlobal("fetch",f);
    const promise = client("/produtos",{method:"POST",body:{}},"p-"+name+failure).catch(()=>null);
    await vi.runAllTimersAsync();
    expect(await promise).toMatchObject({ok:false,unconfirmed:true});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it(name+" aplica prazo HTTP e mantém recuperação de leituras", async()=>{
    const f=vi.fn().mockRejectedValueOnce(new Error("rede")).mockResolvedValueOnce(Response.json({data:[]}));
    vi.stubGlobal("fetch",f);
    const promise=client("/produtos",{},"consulta");
    await vi.runAllTimersAsync();
    expect((await promise).ok).toBe(true);
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
}

it("espaça as chamadas concorrentes no mesmo projeto Bling",async()=>{
  const starts:number[]=[];
  vi.stubGlobal("fetch",vi.fn(async()=>{starts.push(Date.now());return Response.json({data:[]});}));
  const jobs=Promise.all(Array.from({length:4},()=>blingFetch("/produtos/lojas",{},"mesma-loja")));
  await vi.runAllTimersAsync();
  await jobs;
  expect(starts[3]-starts[0]).toBeGreaterThanOrEqual(1000);
});

it("não cria nem altera após consulta de SKU sem resposta, duplicada ou inexata",async()=>{
  for (const data of [null,{}, {data:[{codigo:"A",id:1},{codigo:"A",id:2}]},{data:[{codigo:"AA",id:2}]}]){
    const f=vi.fn(async()=>data===null?new Response("timeout",{status:504}):Response.json(data));
    vi.stubGlobal("fetch",f);
    const job=upsertBlingProduct({nome:"Teste",codigo:"A",tipo:"P",situacao:"A",formato:"S",unidade:"UN",condicao:1},"update","sku");
    await vi.runAllTimersAsync();
    expect(await job).toMatchObject({ok:false});
    expect(f.mock.calls.every((args:any[])=>args[1].method==="GET")).toBe(true);
  }
});

it("orienta o operador quando não há permissão de canais",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("{}",{status:403})));
  await expect(listBlingSalesChannels("sem-acesso")).rejects.toThrow(/permissão.*canais/i);
});
it("impede envio para vínculo de outra loja",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:[{id:90,produto:{id:1},loja:{id:3}}]})));
  await expect(findBlingProductStore("outro",1,2)).rejects.toThrow(/vínculo/i);
});

it.each([["Bling",blingFetch],["Olist",olistFetch]] as const)("%s não interpreta página de erro HTTP 200 como produto criado", async (_,client) => {
  vi.stubGlobal("fetch", vi.fn(async()=>new Response("<html>Erro de proxy</html>")));
  const job=client("/produtos",{method:"POST",body:{}},"proxy");
  await vi.runAllTimersAsync();
  expect(await job).toMatchObject({ok:false,unconfirmed:true});
});
