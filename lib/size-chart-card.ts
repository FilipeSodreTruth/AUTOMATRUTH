import type * as React from "react";
import { readFileSync } from "node:fs";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { SizeChart } from "@/lib/size-chart";
import { FONT_REGULAR_PATH, FONT_BOLD_PATH } from "@/lib/card-icons";
import { encodeWithinBudget, type EncodedImage } from "@/lib/image-budget";

const SIZE = 1200;

const fonts = [
  { name: "Inter", data: readFileSync(FONT_REGULAR_PATH), weight: 400 as const, style: "normal" as const },
  { name: "Inter", data: readFileSync(FONT_BOLD_PATH), weight: 700 as const, style: "normal" as const },
];

// Helper de elemento Satori (evita JSX num .ts) — copiado de lib/card-compositor.ts
// por decisao de projeto (duplicacao disciplinada entre arquivos irmaos, ver CLAUDE.md).
type El = { type: string; props: Record<string, unknown> };
function el(type: string, style: Record<string, unknown>, children?: unknown): El {
  return { type, props: { style, children } };
}

const ACCENT = "#1f2937";
const HEADER_BG = "#111827";
const ROW_ALT_BG = "#f3f4f6";
const BORDER_COLOR = "#e5e7eb";

const DEFAULT_NOTE = "As medidas podem variar até 1 cm.";

// Alturas fixas das faixas que nao escalam (fix round 1: precisavam ser numeros
// explicitos pra calcular quanto espaco sobra pra grade, ja que o satori nao
// devolve altura de layout de volta pro JS).
const TITLE_HEIGHT = 220;
const FOOTER_HEIGHT = 110;
const GRID_MARGIN_X = 56;

// Altura de linha da grade (cabecalho + dados) e sempre "area util / numero de
// linhas", so limitada por CIMA (poucas linhas nao esticam demais). Nunca por
// baixo: um piso minimo faria a grade estourar a area util com muitos
// tamanhos e o rodape cobriria a ultima linha (dano real: numero ilegivel de
// roupa vira devolucao). Sem piso, a soma das alturas nunca passa do espaco
// disponivel — a grade sempre cabe, com qualquer numero de tamanhos.
const MAX_ROW_HEIGHT = 170;

function computeRowHeight(rowCount: number): number {
  const available = SIZE - TITLE_HEIGHT - FOOTER_HEIGHT;
  return Math.min(MAX_ROW_HEIGHT, available / rowCount);
}

// Fonte acompanha a altura de linha pra continuar legivel quando a grade
// fica compacta (muitos tamanhos) — nunca deixa o numero cortado por estourar
// a linha, so encolhe junto. REFERENCE_ROW_HEIGHT e a altura pra qual os
// fontSize abaixo (28/30) foram desenhados; MIN_FONT_SCALE e o piso de
// legibilidade pra nao sumir em tabelas absurdamente grandes.
const REFERENCE_ROW_HEIGHT = 100;
const MIN_FONT_SCALE = 0.5;

function fontScale(rowHeight: number): number {
  return Math.max(MIN_FONT_SCALE, Math.min(1, rowHeight / REFERENCE_ROW_HEIGHT));
}

// Celula de cabecalho: sempre 1 linha so. Rotulo longo ("Circunferencia do
// busto") trunca com reticencias em vez de quebrar — e o que garante todas as
// colunas com a mesma altura (fix round 2: "(CM)" no rotulo quebrava rotulo
// comprido em 2 linhas e desalinhava o cabecalho; unidade agora so no rodape).
function headerCell(text: string, scale: number): El {
  return el("div", {
    display: "flex", flex: 1, paddingLeft: 24, paddingRight: 12,
    fontSize: 28 * scale, fontWeight: 700, color: "#ffffff",
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  }, text);
}

// Cabecalho da tabela: "TAMANHO" + as colunas digitadas, na ordem em que vieram
// (so o rotulo do operador, sem sufixo — a unidade cm e informada uma vez so,
// no rodape).
function headerRow(columns: string[], height: number, scale: number): El {
  return el("div", {
    display: "flex", width: "100%", height, alignItems: "center",
    backgroundColor: HEADER_BG, borderRadius: 12,
  }, [
    headerCell("TAMANHO", scale),
    ...columns.map((col) => headerCell(col.toUpperCase(), scale)),
  ]);
}

// Celula de dado: mesma regra do cabecalho (1 linha so, corta com reticencias).
// Sem isso um valor longo ("38 a 40 aprox.") quebrava em 2 linhas e passava por
// cima do numero da coluna vizinha - duas medidas embaralhadas na mesma area.
function dataCell(text: string, scale: number, bold: boolean): El {
  return el("div", {
    display: "flex", flex: 1, paddingLeft: 24, paddingRight: 12,
    fontSize: 30 * scale, fontWeight: bold ? 700 : 400, color: bold ? ACCENT : "#374151",
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  }, text);
}

// Uma linha por tamanho, valores na mesma ordem das colunas — sem reordenar,
// sem formatar numero, sem inventar unidade: e exatamente o que o operador digitou.
function dataRow(size: string, values: string[], alt: boolean, height: number, scale: number): El {
  return el("div", {
    display: "flex", width: "100%", height, alignItems: "center",
    backgroundColor: alt ? ROW_ALT_BG : "#ffffff",
    borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: BORDER_COLOR,
  }, [
    dataCell(size, scale, true),
    ...values.map((v) => dataCell(v, scale, false)),
  ]);
}

function sizeChartTree(input: { chart: SizeChart; title: string }): El {
  const { chart, title } = input;
  const note = chart.note && chart.note.trim() ? chart.note : DEFAULT_NOTE;
  const footerText = `Medidas em centímetros. ${note}`;
  const rowHeight = computeRowHeight(1 + chart.rows.length);
  const scale = fontScale(rowHeight);

  return el("div", {
    display: "flex", flexDirection: "column", width: SIZE, height: SIZE,
    fontFamily: "Inter", backgroundColor: "#ffffff",
  }, [
    // Faixa de titulo no topo (altura fixa, com overflow hidden como rede de
    // seguranca — nada aqui pode vazar pra cima da grade abaixo).
    el("div", {
      display: "flex", flexDirection: "column", justifyContent: "center", flexShrink: 0,
      width: "100%", height: TITLE_HEIGHT, paddingLeft: GRID_MARGIN_X, paddingRight: GRID_MARGIN_X,
      backgroundColor: HEADER_BG, overflow: "hidden",
    }, [
      // Titulo: no maximo 2 linhas, corta com reticencias — originalName de
      // planilha pode passar de 100 caracteres e "TABELA DE MEDIDAS" abaixo
      // tem que continuar visivel sempre.
      el("div", {
        display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2,
        overflow: "hidden", textOverflow: "ellipsis",
        fontSize: 40, fontWeight: 700, color: "#ffffff", lineHeight: 1.15,
      }, title.toUpperCase()),
      el("div", { display: "flex", fontSize: 26, fontWeight: 400, color: "#d1d5db", marginTop: 10 }, "TABELA DE MEDIDAS"),
    ]),
    // Area util: flex-grow preenche o que sobra entre titulo e rodape, e
    // centraliza a grade verticalmente nela — 2 linhas ou 8 linhas, o quadro
    // fica sempre equilibrado.
    el("div", {
      display: "flex", flexDirection: "column", flex: 1, width: "100%",
      alignItems: "center", justifyContent: "center",
    }, [
      el("div", {
        display: "flex", flexDirection: "column", width: SIZE - GRID_MARGIN_X * 2,
        borderRadius: 12, borderWidth: 1, borderStyle: "solid", borderColor: BORDER_COLOR, overflow: "hidden",
      }, [
        headerRow(chart.columns, rowHeight, scale),
        ...chart.rows.map((row, i) => dataRow(row.size, row.values, i % 2 === 1, rowHeight, scale)),
      ]),
    ]),
    // Rodape: observacao do operador ou frase padrao (altura fixa).
    el("div", {
      display: "flex", flexShrink: 0, width: SIZE, height: FOOTER_HEIGHT,
      alignItems: "center", justifyContent: "center", paddingLeft: GRID_MARGIN_X, paddingRight: GRID_MARGIN_X,
    }, [
      el("div", { display: "flex", fontSize: 22, color: "#6b7280", textAlign: "center" }, footerText),
    ]),
  ]);
}

// Card 1200x1200 desenhado por codigo (nunca por IA) a partir da tabela que o
// operador digitou: fiel e burro, so posiciona o que veio em SizeChart.
export async function renderSizeChartCard(input: {
  chart: SizeChart; title: string; maxBytes: number;
}): Promise<EncodedImage> {
  const tree = sizeChartTree(input);
  const svg = await satori(tree as unknown as React.ReactNode, { width: SIZE, height: SIZE, fonts });
  const png = await sharp(new Resvg(svg, { fitTo: { mode: "width", value: SIZE } }).render().asPng())
    .png({ compressionLevel: 9 })
    .toBuffer();
  return encodeWithinBudget(png, input.maxBytes);
}
