// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpreadsheetImportForm } from "@/components/SpreadsheetImportForm";
import { AI_SPREADSHEET_COLUMNS } from "@/lib/ai-spreadsheet-contract";
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:vi.fn()})}));
let container:HTMLDivElement,root:Root;
const product=(values:Record<string,string>={})=>({...Object.fromEntries(AI_SPREADSHEET_COLUMNS.map(c=>[c,""])),"Tipo de Produto":"Produto Simples","Código SKU":"0001-A","Nome do Produto":"Produto",Custo:"12.5",...values});
let responseRows:Record<string,string>[];
const fetchMock=vi.fn();
beforeEach(()=>{
  vi.stubGlobal("React",React);
  (globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  localStorage.clear();
  container=document.createElement("div");document.body.appendChild(container);root=createRoot(container);
  responseRows=[product()];
  fetchMock.mockReset();fetchMock.mockImplementation(async(url)=>new Response(JSON.stringify(url==="/api/import/prepare-ai"?{ok:true,rows:responseRows,warnings:[],model:"openai/gpt-6-luna",elapsedMs:100,costUSD:0.001}:url==="/api/import-batches"?{ok:true,batchId:"batch"}:{ok:true,productReviewId:"new"})));
  vi.stubGlobal("fetch",fetchMock);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.unstubAllGlobals();});
function button(text:string){const b=[...container.querySelectorAll("button")].find(b=>b.textContent?.includes(text));expect(b,`Botão ${text}`).toBeDefined();return b!;}
async function input(element:HTMLInputElement|HTMLTextAreaElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,"value")!.set!.call(element,value);element.dispatchEvent(new Event("input",{bubbles:true}));});}
async function prepare(){await act(async()=>root.render(createElement(SpreadsheetImportForm,{projectId:"p1"})));await act(async()=>button("Organizar com IA").click());await input(container.querySelector<HTMLTextAreaElement>("#ai-products-input")!,"SKU 0001-A, Produto, custo 12,50");await act(async()=>button("Preparar produtos").click());}

it("prepara na grade editável sem cadastrar produtos e preserva valores",async()=>{
  await prepare();
  expect(container.querySelector<HTMLInputElement>('[aria-label="Linha 1, Código SKU"]')?.value).toBe("0001-A");
  expect(container.querySelector<HTMLInputElement>('[aria-label="Linha 1, Custo"]')?.value).toBe("12.5");
  expect(container.textContent).toContain("Confira a grade");
  expect(fetchMock.mock.calls.map(c=>c[0])).toEqual(["/api/import/prepare-ai"]);
  expect(button("Importar 1 linhas").disabled).toBe(false);
});
it("permite corrigir SKU ausente antes de habilitar importação",async()=>{
  responseRows=[product({"Código SKU":""})];await prepare();
  expect(button("Importar 1 linhas").disabled).toBe(true);
  expect(container.textContent).toContain("Informe o SKU");
  await input(container.querySelector<HTMLInputElement>('[aria-label="Linha 1, Código SKU"]')!,"0002-B");
  expect(button("Importar 1 linhas").disabled).toBe(false);
});
it("falha de IA mantém entrada e grade anterior para nova tentativa",async()=>{
  await prepare();
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ok:false,error:"IA ocupada"}),{status:429}));
  await act(async()=>button("Preparar produtos").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("IA ocupada");
  expect(container.querySelector<HTMLInputElement>('[aria-label="Linha 1, Código SKU"]')?.value).toBe("0001-A");
  expect(container.querySelector<HTMLTextAreaElement>("#ai-products-input")?.value).toContain("0001-A");
});
it("mostra SKU do pai junto do SKU e encaminha códigos exatos na importação explícita",async()=>{
  responseRows=[product({"Tipo de Produto":"Produto Principal","Código SKU":"0000-PAI"}),product({"Tipo de Produto":"Variação","Código SKU":"0001-A","SKU do pai":"0000-PAI","Nome do Produto":"Cor:Azul"})];
  await prepare();
  expect([...container.querySelectorAll("th")].slice(1,4).map(e=>e.textContent)).toEqual(["Tipo","SKU","SKU do pai"]);
  expect(container.querySelector<HTMLInputElement>('[aria-label="Linha 2, SKU do pai"]')?.value).toBe("0000-PAI");
  await act(async()=>button("Importar 2 linhas").click());
  const call=fetchMock.mock.calls.filter(c=>c[0]==="/api/curation/products/process")[1];
  expect(JSON.parse(call[1].body)).toMatchObject({projectId:"p1",preserveSkus:true,row:{"Código SKU":"0001-A","SKU do pai":"0000-PAI",CodigoPai:"0000-PAI"}});
});
it("mantém o vínculo ao alternar para texto e editar a planilha",async()=>{
  responseRows=[product({"Tipo de Produto":"Produto Principal","Código SKU":"PAI-1"}),product({"Tipo de Produto":"Variação","SKU do pai":"PAI-1"})];
  await prepare();
  await act(async()=>button("Ver como texto").click());
  const sheet=[...container.querySelectorAll("textarea")].find(t=>t.id!=="ai-products-input")!;
  await input(sheet,sheet.value.replace("\tProduto\t","\tProduto editado\t"));
  await act(async()=>button("Ver como grade").click());
  expect(container.querySelector<HTMLInputElement>('[aria-label="Linha 2, SKU do pai"]')?.value).toBe("PAI-1");
  expect(button("Importar 2 linhas").disabled).toBe(false);
});
it("clipboard vazio não desativa validação da prévia existente",async()=>{
  responseRows=[product({"Código SKU":""})];await prepare();
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{readText:async()=>""}});
  await act(async()=>button("Colar planilha").click());
  expect(button("Importar 1 linhas").disabled).toBe(true);
  expect(container.textContent).toContain("Informe o SKU");
});
it("mantém agrupamento de variações de CSV manual legado após editar como texto",async()=>{
  await act(async()=>root.render(createElement(SpreadsheetImportForm,{projectId:"p1"})));
  await act(async()=>button("Ver como texto").click());
  let sheet=container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Conteúdo da planilha"]')!;
  await input(sheet,"Tipo de Produto\tCódigo SKU\tNome do Produto\nProduto Principal\tPAI\tNome do principal\nVariação\tFILHO\tCor:Azul");
  await act(async()=>button("Ver como grade").click());
  await act(async()=>button("Ver como texto").click());
  sheet=container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Conteúdo da planilha"]')!;
  await input(sheet,sheet.value.replace("Nome do principal","Nome revisado"));
  await act(async()=>button("Ver como grade").click());
  await act(async()=>button("Importar 2 linhas").click());
  const call=fetchMock.mock.calls.filter(c=>c[0]==="/api/curation/products/process")[1];
  expect(JSON.parse(call[1].body)).toMatchObject({preserveSkus:false,row:{CodigoPai:"PAI","SKU do pai":"PAI"}});
});
