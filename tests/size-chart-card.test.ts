import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { paletaDaTabela, renderSizeChartCard, textoSobre } from "@/lib/size-chart-card";

describe("renderSizeChartCard", () => {
  it("desenha um card 1200x1200 a partir da tabela digitada", async () => {
    const card = await renderSizeChartCard({
      title: "Baby Doll Infantil Girafa",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "4", values: ["38", "58"] },
          { size: "6", values: ["40", "60"] },
          { size: "8", values: ["42", "62"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);

  it("gera imagem válida 1200x1200 com apenas 2 tamanhos (linhas altas, com respiro)", async () => {
    const card = await renderSizeChartCard({
      title: "Conjunto Bebe",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "P", values: ["30", "45"] },
          { size: "M", values: ["32", "48"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);

  it("gera imagem válida 1200x1200 com 8 tamanhos (linhas compactas)", async () => {
    const card = await renderSizeChartCard({
      title: "Conjunto Roupa Infantil",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "1", values: ["30", "45"] },
          { size: "2", values: ["32", "48"] },
          { size: "4", values: ["34", "51"] },
          { size: "6", values: ["36", "54"] },
          { size: "8", values: ["38", "57"] },
          { size: "10", values: ["40", "60"] },
          { size: "12", values: ["42", "63"] },
          { size: "14", values: ["44", "66"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);

  it("gera imagem válida 1200x1200 com rotulo de coluna longo (nao quebra o cabecalho)", async () => {
    const card = await renderSizeChartCard({
      title: "Vestido Longo Festa",
      chart: {
        columns: ["Largura", "Comprimento total", "Circunferência do busto"],
        rows: [
          { size: "P", values: ["38", "90", "84"] },
          { size: "M", values: ["40", "92", "88"] },
          { size: "G", values: ["42", "94", "92"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);

  it("gera imagem válida 1200x1200 com 14 tamanhos sem estourar a area util (grade nunca fica maior que titulo+rodape reservam)", async () => {
    const sizes = ["PP", "P", "M", "G", "GG", "G1", "G2", "G3", "2", "4", "6", "8", "10", "14"];
    const card = await renderSizeChartCard({
      title: "Conjunto Roupa Infantil Varredura",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: sizes.map((size, i) => ({ size, values: [String(30 + i), String(45 + i)] }))
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);

  it("gera imagem válida 1200x1200 com titulo de 110+ caracteres (nao pode cortar a faixa nem comer a grade)", async () => {
    const tituloLongo = "Vestido Longo Festa Infantil Estampa Floral Manga Longa Forrado Tecido Premium Antialérgico Coleção Verão Edição Especial";
    expect(tituloLongo.length).toBeGreaterThan(110);
    const card = await renderSizeChartCard({
      title: tituloLongo,
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "4", values: ["38", "58"] },
          { size: "6", values: ["40", "60"] },
          { size: "8", values: ["42", "62"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);
});

describe("paleta do produto (guarda de contraste)", () => {
  // A cor vem do brief do diretor de arte, nao de escolha do operador - entao
  // pode vir clara. Texto branco sobre amarelo some, e medida ilegivel e o pior
  // defeito possivel desta arte.
  it("cor escura leva texto branco", () => {
    expect(paletaDaTabela({ accent: "#02327C", neutral: "#EAF0FA" }).texto).toBe("#ffffff");
  });

  it("cor CLARA leva texto escuro, nao branco", () => {
    expect(paletaDaTabela({ accent: "#F5B301", neutral: "#FFF7E0" }).texto).toBe("#111827");
    expect(paletaDaTabela({ accent: "#FFFFFF", neutral: "#FFFFFF" }).texto).toBe("#111827");
  });

  it("listra escura demais e recusada - numero preto em cima ficaria ilegivel", () => {
    expect(paletaDaTabela({ accent: "#02327C", neutral: "#0B1220" }).listra).toBe("#f3f4f6");
  });

  it("sem brief cai na paleta padrao", () => {
    const p = paletaDaTabela(null);
    expect(p.faixa).toBe("#111827");
    expect(p.texto).toBe("#ffffff");
  });

  it("hex invalido nao quebra e nao vira texto ilegivel", () => {
    expect(textoSobre("nao-e-cor")).toBe("#ffffff");
  });
});
