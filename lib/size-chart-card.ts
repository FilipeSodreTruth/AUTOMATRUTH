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

// Altura de linha da grade (cabecalho + dados) e proporcional ao espaco
// disponivel, dentro de um minimo/maximo legivel — poucas linhas ficam com
// respiro, muitas ficam compactas, mas o bloco sempre ocupa (e centraliza) a
// area util entre o titulo e o rodape. Nunca estica fonte, so altura/gap.
const MIN_ROW_HEIGHT = 70;
const MAX_ROW_HEIGHT = 170;

function computeRowHeight(rowCount: number): number {
  const available = SIZE - TITLE_HEIGHT - FOOTER_HEIGHT;
  const raw = available / rowCount;
  return Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, raw));
}

// Celula de cabecalho: sempre 1 linha so. Rotulo longo ("Circunferencia do
// busto") trunca com reticencias em vez de quebrar — e o que garante todas as
// colunas com a mesma altura (fix round 2: "(CM)" no rotulo quebrava rotulo
// comprido em 2 linhas e desalinhava o cabecalho; unidade agora so no rodape).
function headerCell(text: string): El {
  return el("div", {
    display: "flex", flex: 1, paddingLeft: 24, paddingRight: 12,
    fontSize: 28, fontWeight: 700, color: "#ffffff",
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  }, text);
}

// Cabecalho da tabela: "TAMANHO" + as colunas digitadas, na ordem em que vieram
// (so o rotulo do operador, sem sufixo — a unidade cm e informada uma vez so,
// no rodape).
function headerRow(columns: string[], height: number): El {
  return el("div", {
    display: "flex", width: "100%", height, alignItems: "center",
    backgroundColor: HEADER_BG, borderRadius: 12,
  }, [
    headerCell("TAMANHO"),
    ...columns.map((col) => headerCell(col.toUpperCase())),
  ]);
}

// Uma linha por tamanho, valores na mesma ordem das colunas — sem reordenar,
// sem formatar numero, sem inventar unidade: e exatamente o que o operador digitou.
function dataRow(size: string, values: string[], alt: boolean, height: number): El {
  return el("div", {
    display: "flex", width: "100%", height, alignItems: "center",
    backgroundColor: alt ? ROW_ALT_BG : "#ffffff",
    borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: BORDER_COLOR,
  }, [
    el("div", {
      display: "flex", flex: 1, paddingLeft: 24, fontSize: 30, fontWeight: 700, color: ACCENT,
    }, size),
    ...values.map((v) =>
      el("div", {
        display: "flex", flex: 1, paddingLeft: 24, fontSize: 30, color: "#374151",
      }, v)
    ),
  ]);
}

function sizeChartTree(input: { chart: SizeChart; title: string }): El {
  const { chart, title } = input;
  const note = chart.note && chart.note.trim() ? chart.note : DEFAULT_NOTE;
  const footerText = `Medidas em centímetros. ${note}`;
  const rowHeight = computeRowHeight(1 + chart.rows.length);

  return el("div", {
    display: "flex", flexDirection: "column", width: SIZE, height: SIZE,
    fontFamily: "Inter", backgroundColor: "#ffffff",
  }, [
    // Faixa de titulo no topo (altura fixa).
    el("div", {
      display: "flex", flexDirection: "column", justifyContent: "center", flexShrink: 0,
      width: "100%", height: TITLE_HEIGHT, paddingLeft: GRID_MARGIN_X, paddingRight: GRID_MARGIN_X,
      backgroundColor: HEADER_BG,
    }, [
      el("div", { display: "flex", fontSize: 40, fontWeight: 700, color: "#ffffff", lineHeight: 1.15 }, title.toUpperCase()),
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
        headerRow(chart.columns, rowHeight),
        ...chart.rows.map((row, i) => dataRow(row.size, row.values, i % 2 === 1, rowHeight)),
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
