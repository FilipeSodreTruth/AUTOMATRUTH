import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareAiSpreadsheetInput, organizeSpreadsheetWithAi } from "@/lib/ai-spreadsheet";
import { AI_SPREADSHEET_COLUMNS, validateAiSpreadsheetRows } from "@/lib/ai-spreadsheet-contract";
import { parseTableToCanonical, rowsToTsv } from "@/lib/spreadsheet-grid";
import { constructionSupplierTsv } from "./fixtures/spreadsheet/construcao";

const blank = () => Object.fromEntries(AI_SPREADSHEET_COLUMNS.map(c => [c, ""]));
function product(sku = "0001-A", values: Record<string,string> = {}) {
  return { ...blank(), "Tipo de Produto": "Produto Simples", "Código SKU": sku, "Nome do Produto": "Produto", ...values };
}
function respond(rows: Record<string,unknown>[], warnings: unknown[] = []) {
  return new Response(JSON.stringify({ choices:[{finish_reason:"stop",message:{content:JSON.stringify({rows,warnings})}}],usage:{cost:0.001} }));
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("preparação da entrada da IA", () => {
  it("aceita a tabela de construção com polegadas, texto multilinha e colunas vazias à direita", () => {
    const parsed = prepareAiSpreadsheetInput(constructionSupplierTsv,"text");
    expect(parsed.kind).toBe("table");
    expect(parsed.headers).toHaveLength(15);
    expect(parsed.records.map(r=>r.values["Código SKU"])).toEqual(["08463","12781","25930","15618","15935","25929","26393","09713","19230","30872"]);
    expect(parsed.records[2].values["Principais informações do produto / análise"]).toContain('Bitola: 1/2" - 3/4" - 1"');
    expect(parsed.records[6].values["Principais informações do produto / análise"]).toContain("produto\nTem fechamento de cerâmica.");
    expect(parsed.records[7].values["Principais informações do produto / análise"]).toContain('1.1/2" - DN 40');
    expect(parsed.records[9].values["Profundidade Embalado (cm)"]).toBe("25,20");
  });
  it("aceita aspas literais em polegadas no meio de células sem mesclar produtos", () => {
    const parsed = prepareAiSpreadsheetInput('SKU\tNome\tInformações\n0001\tAcabamento\tBitola: 1/2" - 3/4" - 1"\n0002\tVálvula\tBitola de 1.1/2" - DN 40',"text");
    expect(parsed.records).toHaveLength(2);
    expect(parsed.records[0].values.Informações).toBe('Bitola: 1/2" - 3/4" - 1"');
  });
  it("reconhece o SKU mesmo após um cabeçalho com símbolo de polegada", () => {
    const parsed=prepareAiSpreadsheetInput('Nome\tBitola (")\tSKU\nProduto\t1/2"\t0001-A',"text");
    expect(parsed.kind).toBe("table");
    expect(parsed.mapping).toEqual(["Nome do Produto",null,"Código SKU"]);
    expect(parsed.records[0].values.SKU).toBe("0001-A");
  });
  it("ignora somente colunas sem título e sem dados, mantendo o mapeamento depois delas", () => {
    const parsed=prepareAiSpreadsheetInput("\tSKU\t\tNome\t\n\t0001-A\t\tProduto\t\n", "csv");
    expect(parsed.headers).toEqual(["SKU","Nome"]);
    expect(parsed.mapping).toEqual(["Código SKU","Nome do Produto"]);
    expect(parsed.records[0].values).toEqual({SKU:"0001-A",Nome:"Produto"});
    expect(()=>prepareAiSpreadsheetInput("SKU\tNome\t\n0001\tProduto\tdado sem título", "csv")).toThrow(/cabeçalho|coluna/i);
  });
  it("preserva descrições com aspas ao editar a grade como texto", () => {
    const rows=[product("0001",{"Principais informações do produto":'Bitola: 1/2" - 1"'}),product("0002",{"Principais informações do produto":'"Premium" modelo'})];
    const parsed=parseTableToCanonical(rowsToTsv(rows,AI_SPREADSHEET_COLUMNS));
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows.map(r=>r["Principais informações do produto"])).toEqual(['Bitola: 1/2" - 1"','"Premium" modelo']);
  });
  it("lê CSV antes da IA preservando células vazias, aspas, multilinha e zeros", () => {
    const parsed = prepareAiSpreadsheetInput('SKU;Nome;Custo;EAN\n0001-A;"Produto; teste";;00012345678905\n0002;"Duas\nlinhas";0;', "csv");
    expect(parsed.kind).toBe("table");
    expect(parsed.records).toEqual([
      { sourceRow:1, values:{SKU:"0001-A",Nome:"Produto; teste",Custo:"",EAN:"00012345678905"} },
      { sourceRow:2, values:{SKU:"0002",Nome:"Duas\nlinhas",Custo:"0",EAN:""} }
    ]);
  });
  it("não interpreta prosa com ponto e vírgula como cabeçalho CSV", () => {
    expect(prepareAiSpreadsheetInput("Produto SKU A; custo 10\nOutro SKU B; custo 20", "text").kind).toBe("text");
  });
  it("recusa linhas CSV desalinhadas e cabeçalhos duplicados", () => {
    expect(() => prepareAiSpreadsheetInput("SKU;Nome\nA;Produto;extra", "csv")).toThrow(/colunas/i);
    expect(() => prepareAiSpreadsheetInput("SKU;SKU\nA;B", "csv")).toThrow(/repetid/i);
  });
  it("recusa aspas sem fechamento sem fundir dois produtos em um", () => {
    expect(() => prepareAiSpreadsheetInput('SKU;Nome\n0001;"Primeiro\n0002;Segundo',"csv")).toThrow(/aspas/i);
    expect(() => prepareAiSpreadsheetInput('SKU;Nome\n0001;"Primeiro"texto',"csv")).toThrow(/aspas/i);
  });
  it("carrega as sete linhas do arquivo de exemplo", () => {
    expect(prepareAiSpreadsheetInput(readFileSync("public/modelos/planilha-exemplo-produtos.csv","utf8"), "csv").records).toHaveLength(7);
  });
  it("mantém a última célula vazia de uma tabela TSV", () => {
    for(const format of ["csv","text"] as const) {
      const input=prepareAiSpreadsheetInput("SKU\tNome\tCusto\n0001-A\tProduto\t\n",format);
      expect(input.records[0].values).toEqual({SKU:"0001-A",Nome:"Produto",Custo:""});
    }
  });
  it("recusa entrada vazia, grande demais ou mais de 200 registros", () => {
    expect(() => prepareAiSpreadsheetInput(" ","text")).toThrow(/cole|envie/i);
    expect(() => prepareAiSpreadsheetInput("A".repeat(150001),"text")).toThrow(/150/);
    expect(() => prepareAiSpreadsheetInput("SKU;Nome\n"+Array.from({length:201},(_,i)=>`${i};Produto`).join("\n"),"csv")).toThrow(/200/);
  });
});

describe("validação editável da prévia", () => {
  it("preserva custo zero e aponta custo ausente sem bloquear", () => {
    expect(validateAiSpreadsheetRows([product("A",{Custo:"0"})])).toEqual([]);
    expect(validateAiSpreadsheetRows([product()])).toEqual([expect.objectContaining({row:1,field:"Custo",severity:"warning"})]);
  });
  it("bloqueia SKU ausente/duplicado, pai inválido e número inválido", () => {
    const rows = [product("A"),product("A"),product("",{"Tipo de Produto":"Variação","SKU do pai":"A",Custo:"abc"})];
    const issues = validateAiSpreadsheetRows(rows);
    expect(issues.filter(i=>i.severity==="error").map(i=>[i.row,i.field])).toEqual(expect.arrayContaining([[1,"Código SKU"],[2,"Código SKU"],[3,"Código SKU"],[3,"SKU do pai"],[3,"Custo"]]));
  });
  it("aceita filho antes do pai e impede pai simples ou vínculo circular", () => {
    const child=product("FILHO",{"Tipo de Produto":"Variação","SKU do pai":"PAI",Custo:"2"});
    expect(validateAiSpreadsheetRows([child,product("PAI",{"Tipo de Produto":"Produto Principal",Custo:"2"})])).toEqual([]);
    expect(validateAiSpreadsheetRows([child,product("PAI")]).some(i=>i.field==="SKU do pai"&&i.severity==="error")).toBe(true);
  });
});

describe("OpenRouter para preparar a grade", () => {
  it("usa Luna, manda objetos com células e retorna a prévia sem inventar valores", async () => {
    vi.stubEnv("AI_API_KEY","test-key");
    const fetchMock=vi.fn(async(_url:string,_init:RequestInit)=>respond([{sourceRow:1,...product("0001-A",{Custo:"0","GTIN/EAN (Código de Barras)":"00012345678905"})}]));
    vi.stubGlobal("fetch",fetchMock);
    const result=await organizeSpreadsheetWithAi("SKU;Nome;Custo;EAN\n0001-A;Produto;0;00012345678905","csv");
    expect(result.rows[0]).toMatchObject({"Código SKU":"0001-A",Custo:"0","GTIN/EAN (Código de Barras)":"00012345678905"});
    expect(result.rows[0]).not.toHaveProperty("sourceRow");
    const request=JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    expect(request.model).toBe("openai/gpt-6-luna");
    expect(request.messages[1].content).toContain('"SKU":"0001-A"');
    expect(request.reasoning).toEqual({enabled:false});
  });
  it("recusa código alterado pelo modelo e linha omitida", async () => {
    vi.stubEnv("AI_API_KEY","test-key");
    vi.stubGlobal("fetch",vi.fn(async()=>respond([{sourceRow:1,...product("0001A")}])));
    await expect(organizeSpreadsheetWithAi("SKU;Nome\n0001-A;Produto","csv")).rejects.toThrow(/código|SKU/i);
    vi.stubGlobal("fetch",vi.fn(async()=>respond([])));
    await expect(organizeSpreadsheetWithAi("SKU;Nome\n0001-A;Produto","csv")).rejects.toThrow(/linha|produto/i);
  });
  it("informa falha do provedor sem repassar sua resposta ou credenciais", async () => {
    vi.stubEnv("AI_API_KEY","test-key");
    vi.stubGlobal("fetch",vi.fn(async()=>new Response('{"error":{"message":"test-key"}}',{status:429})));
    await expect(organizeSpreadsheetWithAi("SKU A, nome Produto","text")).rejects.toThrow(/ocupad|limite/i);
  });
  it("leva o pai anterior para o próximo lote e valida vínculos ao final", async () => {
    vi.stubEnv("AI_API_KEY","test-key");
    const rows=Array.from({length:26},(_,i)=>i===24?product("PAI",{"Tipo de Produto":"Produto Principal",Custo:"2"}):i===25?product("FILHO",{"Tipo de Produto":"Variação","SKU do pai":"PAI",Custo:"2"}):product(`S-${i}`,{Custo:"2"}));
    const fetchMock=vi.fn(async(_url:unknown, init:RequestInit)=>{
      const payload=JSON.parse(String(init.body));
      const input=JSON.parse(payload.messages[1].content);
      return respond(input.records.map((r:{sourceRow:number})=>({sourceRow:r.sourceRow,...rows[r.sourceRow-1]})));
    });
    vi.stubGlobal("fetch",fetchMock);
    const result=await organizeSpreadsheetWithAi("SKU;Nome\n"+rows.map(r=>`${r["Código SKU"]};Produto`).join("\n"),"csv");
    expect(result.rows).toHaveLength(26);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body)).messages[1].content).toContain('"precedingParentSku":"PAI"');
    expect(result.warnings.filter(i=>i.severity==="error")).toEqual([]);
  });
});
