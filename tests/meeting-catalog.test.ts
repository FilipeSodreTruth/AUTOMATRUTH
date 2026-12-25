import { expect, test, vi, beforeEach, afterEach } from "vitest";
import { Workbook } from "exceljs";
import { PDFDocument } from "pdf-lib";
import { POST } from "@/app/api/pre-venda/catalogo/route";
import { newMeeting, readMeeting, analyze } from "@/lib/meeting-project";
import { catalogProduct, catalogTarget } from "@/lib/meeting-catalog";

const user = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({
  getSessionUser: user,
  isCliente: (u: { role: string }) => u.role === "cliente"
}));
beforeEach(() => user.mockResolvedValue({ role: "operador" }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
async function upload(bytes: BlobPart, filename = "lista.csv", ai: boolean | "auto" = false) {
  const data = new FormData();
  data.set("file", new File([bytes], filename));
  if (ai) data.set("ai", ai === "auto" ? "auto" : "1");
  const res = await POST(
    new Request("http://localhost/api/pre-venda/catalogo", { method: "POST", body: data })
  );
  return { status: res.status, ...(await res.json()) };
}
test("bloqueia arquivo fora da sessão interna", async () => {
  user.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "cliente" });
  expect((await upload("")).status).toBe(401);
  expect((await upload("")).status).toBe(403);
});
test("CSV separa venda, custo e código, preserva aspas, centavos e o produto sem venda", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const result = await upload(
    'Lista 01\nSKU;Descrição;Custo;Preço de venda\n001;"Camisa; azul";R$ 10,30;29,90\n320;Pijama;1.230,00;'
  );
  expect(result.rows).toMatchObject([
    { sku: "001", name: "Camisa; azul", cost: "10,30", price: "29,90" },
    { cost: "1230,00", price: "" }
  ]);
  expect(fetcher).not.toHaveBeenCalled();
});
test("preço único de fornecedor é custo e valor inválido não vira zero", async () => {
  expect((await upload("Produto;Preço\nTênis;12,34\nOutro;a combinar")).rows).toMatchObject([
    { cost: "12,34", price: "" },
    { cost: "", price: "" }
  ]);
  expect((await upload("Produto;Preço de venda\nKit;19,90")).rows[0]).toMatchObject({
    cost: "",
    price: "19,90"
  });
});
test("XLSX respeita abas, medidas completas e fórmulas sem resultado", async () => {
  const wb = new Workbook();
  wb.addWorksheet("Lote 1").addRows([
    ["Produto", "Custo", "Peso (g)", "Altura", "Largura", "Comprimento"],
    ["Kit", 8, 100, 15, 16, 4]
  ]);
  wb.addWorksheet("Lote 2").addRows([
    ["Nome", "Atacado"],
    ["Pijama", { formula: "A2*2" }]
  ]);
  const res = await upload(new Uint8Array(await wb.xlsx.writeBuffer()), "produtos.xlsx");
  expect(res.rows).toMatchObject([
    { name: "Kit", cost: "8,00", dimensions: { weightG: 100, widthCm: 16 } },
    { name: "Pijama", cost: "" }
  ]);
  const p = catalogProduct(res.rows[0], 3, "gold_pro", true, "10");
  const meeting = newMeeting();
  meeting.products = [p];
  expect(readMeeting(JSON.stringify(meeting)).products[0]).toMatchObject({
    listing: { weightG: "100", packageMode: "manual", listingTypeId: "gold_pro" },
    scenario: { price: "" }
  });
});
test("PDF de texto separa os itens e ignora totais", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  page.drawText("Kit de Frascos   R$ 8,00", { x: 50, y: 500 });
  page.drawText("Pijama   R$ 16,50", { x: 50, y: 460 });
  page.drawText("Total   R$ 24,50", { x: 50, y: 420 });
  const result = await upload(new Uint8Array(await pdf.save()), "catalogo.pdf");
  expect(result.rows).toMatchObject([
    { name: "Kit de Frascos", cost: "8,00", price: "" },
    { name: "Pijama", cost: "16,50" }
  ]);
});
test("IA opcional sobre imagem de PDF exige revisão e rejeita resposta cortada", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Caneca 10,25", { x: 30, y: 240 });
  const bytes = new Uint8Array(await pdf.save());
  vi.stubEnv("AI_API_KEY", "teste");
  const fetcher = vi.fn(async (_url, init) => {
    expect(JSON.parse(init.body).messages[1].content[1].image_url.url).toMatch(/^data:image\/jpeg/);
    const { loadImage, createCanvas } = await import("@napi-rs/canvas");
    const img = await loadImage(
      Buffer.from(JSON.parse(init.body).messages[1].content[1].image_url.url.split(",")[1], "base64")
    );
    const ctx = createCanvas(img.width, img.height).getContext("2d");
    ctx.drawImage(img, 0, 0);
    expect(ctx.getImageData(0, 0, img.width, img.height).data.some((v) => v < 150)).toBe(true);
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              items: [{ name: "Caneca", cost: "10.25", sku: "010", price: "", source: 1 }]
            })
          }
        }
      ]
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const res = await upload(bytes, "scan.pdf", true);
  expect(res.rows).toMatchObject([{ name: "Caneca", cost: "10,25", price: "" }]);
  fetcher.mockImplementation(async () => Response.json({ choices: [{ finish_reason: "length" }] }));
  expect((await upload(bytes, "scan.pdf", true)).ok).toBe(false);
});
test("meta sem venda usa a tarifa da faixa final e nunca grava como preço observado", async () => {
  const p = catalogProduct(
    { sku: "1", name: "Kit", cost: "8,00", price: "", source: "Pág. 1" },
    1,
    "gold_pro",
    true,
    "10"
  );
  const a = analyze(p, { ...newMeeting().fiscal, mode: "manual", manual: "6", confirmed: true });
  const calls: number[] = [];
  const target = await catalogTarget(a, async (price) => {
    calls.push(price);
    return {
      commission: 19,
      total: Math.round(price * 19) / 100,
      fee: 0,
      freight: price < 25 ? 11 : 12.95,
      weight: 160,
      free: true
    };
  });
  expect(target).toBeCloseTo(32.24, 1);
  expect(calls).toContain(target);
  expect(p.scenario.price).toBe("");
  expect(p.offers).toEqual([]);
});

test("PDF com cabeçalho de venda não vira custo e tabela com dois preços mantém a ordem", async () => {
  const pdf = await PDFDocument.create();
  const single = pdf.addPage();
  single.drawText("Produto      Preço de venda", { x: 30, y: 550 });
  single.drawText("Mochila      R$ 89,90", { x: 30, y: 520 });
  const both = pdf.addPage();
  both.drawText("Produto      Atacado     Varejo", { x: 30, y: 550 });
  both.drawText("Camisa       R$ 10,00     R$ 25,50", { x: 30, y: 520 });
  const result = await upload(new Uint8Array(await pdf.save()), "lista.pdf");
  expect(result.rows).toMatchObject([
    { name: "Mochila", cost: "", price: "89,90" },
    { name: "Camisa", cost: "10,00", price: "25,50" }
  ]);
});
test("não desloca colunas quando CSV possui vírgulas decimais sem aspas", async () => {
  const result = await upload("Produto,Custo,Preço de venda\nSapato,19,90,45,90");
  expect(result.ok).toBe(false);
});

const answer = (items: unknown[]) =>
  Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ items }) } }] });
const caneca = { name: "Caneca", cost: "10.25", price: "", sku: "", source: 2 };
const irregular = "Referência comercial;R$ un\nCaneca;10,25";
function provider() {
  vi.stubEnv("AI_API_KEY", "teste");
  vi.stubEnv("AI_MODEL", "outro-modelo");
  vi.stubEnv("AI_CATALOG_MODEL", "");
  vi.stubEnv("AI_CATALOG_FALLBACK_MODEL", "");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, requests: () => fetcher.mock.calls.map(([, init]) => JSON.parse(String(init!.body))) };
}
test("automático lê 162 linhas reconhecidas sem chamar IA e deixa o preço de venda vazio", async () => {
  const { fetcher } = provider();
  const data =
    "NOME,CUSTO\n" + Array.from({ length: 162 }, (_, i) => "Regata " + i + ',"R$ 9,50"').join("\n");
  const res = await upload(data, "catalogo.csv", "auto");
  expect(res.rows).toHaveLength(162);
  expect(res.rows[161]).toMatchObject({ name: "Regata 161", cost: "9,50", price: "" });
  expect(res.readers).toEqual(["Leitor local"]);
  expect(fetcher).not.toHaveBeenCalled();
});
test("modo local nunca transmite o arquivo mesmo se o cabeçalho for desconhecido", async () => {
  const { fetcher } = provider();
  expect((await upload(irregular)).ok).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
test("planilha mista envia só a aba sem padrão ao Luna e preserva a ordem original", async () => {
  const { fetcher, requests } = provider();
  const wb = new Workbook();
  wb.addWorksheet("Primeira").addRows([
    ["Nome", "Custo"],
    ["Sigiloso", 15]
  ]);
  wb.addWorksheet("Segunda").addRows([
    ["Referência comercial", "R$ un"],
    ["Caneca", 10.25]
  ]);
  wb.addWorksheet("Fim").addRows([
    ["Produto", "Custo"],
    ["Calça", 22]
  ]);
  fetcher.mockResolvedValueOnce(answer([caneca]));
  const result = await upload(new Uint8Array(await wb.xlsx.writeBuffer()), "lotes.xlsx", "auto");
  expect(requests().map((r) => r.model)).toEqual(["openai/gpt-6-luna"]);
  expect(requests()[0].messages[1].content).not.toContain("Sigiloso");
  expect(result.rows.map((r: { name: string }) => r.name)).toEqual(["Sigiloso", "Caneca", "Calça"]);
  expect(result.readers).toEqual(["Leitor local", "GPT-6 Luna"]);
});
test("PDF automático usa Luna e refaz no Haiku uma resposta truncada", async () => {
  const { fetcher, requests } = provider();
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Caneca 10,25", { x: 30, y: 240 });
  fetcher
    .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "length" }] }))
    .mockResolvedValueOnce(answer([{ ...caneca, source: 1 }]));
  const result = await upload(new Uint8Array(await pdf.save()), "itens.pdf", "auto");
  expect(requests().map((r) => r.model)).toEqual(["openai/gpt-6-luna", "anthropic/claude-haiku-5.5"]);
  expect(result.readers).toEqual(["Claude Haiku 5.5"]);
  expect(result.rows).toMatchObject([{ name: "Caneca", cost: "10,25" }]);
  expect(result.warnings.join(" ")).toMatch(/segunda tentativa/i);
});
test.each([
  [],
  [{ ...caneca, cost: "99.99" }],
  [{ ...caneca, source: 3 }],
  [caneca, caneca],
  [{ ...caneca, cost: "dez" }]
])("não aceita extração inconsistente e usa segunda tentativa %#", async (...bad) => {
  const { fetcher } = provider();
  fetcher.mockResolvedValueOnce(answer(bad)).mockResolvedValueOnce(answer([caneca]));
  const res = await upload(irregular, "itens.csv", "auto");
  expect(res.rows).toHaveLength(1);
  expect(res.rows[0].cost).toBe("10,25");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
test("não aciona outra IA em caso de chave inválida ou falta de saldo", async () => {
  const { fetcher } = provider();
  fetcher.mockResolvedValueOnce(new Response("", { status: 402 }));
  const res = await upload(irregular, "itens.csv", "auto");
  expect(res.error).toMatch(/saldo/);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("refaz a extração quando a IA omite uma linha com custo explícito", async () => {
  const { fetcher, requests } = provider();
  fetcher
    .mockResolvedValueOnce(answer([caneca]))
    .mockResolvedValueOnce(answer([caneca, { name: "Prato", price: "", cost: "15.90", sku: "", source: 3 }]));
  const result = await upload(irregular + "\nPrato;R$ 15,90", "itens.csv", "auto");
  expect(requests().map((r) => r.model)).toEqual(["openai/gpt-6-luna", "anthropic/claude-haiku-5.5"]);
  expect(result.rows).toHaveLength(2);
});

test("não envia o conteúdo das colunas e linhas ocultas do Excel para a IA", async () => {
  const { fetcher, requests } = provider();
  const wb = new Workbook(),
    tab = wb.addWorksheet("Dados");
  tab.addRows([
    ["Artigo", "Atacado", "Interno"],
    ["Caneca", 10.25, "observação privada"],
    ["Outro", 17, "gerência"]
  ]);
  tab.getColumn(3).hidden = true;
  tab.getRow(3).hidden = true;
  fetcher.mockResolvedValueOnce(answer([caneca]));
  const data = await upload(new Uint8Array(await wb.xlsx.writeBuffer()), "lote.xlsx", "auto");
  expect(data.ok).toBe(true);
  expect(requests()[0].messages[1].content).not.toMatch(/privada|gerência|Outro|Interno/);
});

test.each(["png", "jpg"])("foto %s só usa IA após validar e reduzir a imagem", async ext => {
  const { default: sharp } = await import("sharp");
  const img = sharp({create: {width: 15, height: 20, channels: 3, background: "white"}});
  const bytes = new Uint8Array(await (ext === "png" ? img.png() : img.jpeg()).toBuffer());
  const { fetcher, requests } = provider();
  expect((await upload(bytes, "lista."+ext)).error).toMatch(/IA/);
  expect((await upload("imagem inválida", "lista."+ext, "auto")).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(answer([{ ...caneca, source: 1 }]));
  const res = await upload(bytes, "lista."+ext, "auto");
  expect(res.rows[0]).toMatchObject({name:"Caneca", cost:"10,25"});
  expect(JSON.stringify(requests())).toContain("data:image/jpeg;base64,");
});

test("Word lê tabelas com texto fragmentado e parágrafos sem enviar à IA", async () => {
  const {default: JSZip} = await import("jszip");
  const zip = new JSZip();
  const table = [["Produto","Custo"],["Café &amp; Leite","12,30"]].map(row =>
    "<w:tr>"+row.map(cell=>"<w:tc><w:p><w:r><w:t>"+cell+"</w:t></w:r></w:p></w:tc>").join("")+"</w:tr>").join("");
  zip.file("word/document.xml", '<w:document xmlns:w="word"><w:body><w:tbl>'+table+
    '</w:tbl><w:p><w:r><w:t>Produto</w:t><w:tab/><w:t>Custo</w:t></w:r></w:p><w:p><w:r><w:t>Ca</w:t><w:t>neca</w:t><w:tab/><w:t>4,00</w:t></w:r></w:p></w:body></w:document>');
  const {fetcher} = provider();
  const res = await upload(await zip.generateAsync({type:"arraybuffer"}),"lista.docx","auto");
  expect(res.rows).toMatchObject([{name:"Café & Leite",cost:"12,30"},{name:"Caneca",cost:"4,00"}]);
  expect(fetcher).not.toHaveBeenCalled();
});
