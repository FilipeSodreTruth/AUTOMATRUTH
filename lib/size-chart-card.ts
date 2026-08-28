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

// Cabecalho da tabela: "TAMANHO" + as colunas digitadas, na ordem em que vieram.
function headerRow(columns: string[]): El {
  return el("div", {
    display: "flex", width: "100%", backgroundColor: HEADER_BG, borderRadius: 12,
  }, [
    el("div", {
      display: "flex", flex: 1, paddingTop: 20, paddingBottom: 20, paddingLeft: 24,
      fontSize: 28, fontWeight: 700, color: "#ffffff",
    }, "TAMANHO"),
    ...columns.map((col) =>
      el("div", {
        display: "flex", flex: 1, paddingTop: 20, paddingBottom: 20, paddingLeft: 24,
        fontSize: 28, fontWeight: 700, color: "#ffffff",
      }, col.toUpperCase())
    ),
  ]);
}

// Uma linha por tamanho, valores na mesma ordem das colunas — sem reordenar,
// sem formatar numero, sem inventar unidade: e exatamente o que o operador digitou.
function dataRow(size: string, values: string[], alt: boolean): El {
  return el("div", {
    display: "flex", width: "100%", backgroundColor: alt ? ROW_ALT_BG : "#ffffff",
    borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: BORDER_COLOR,
  }, [
    el("div", {
      display: "flex", flex: 1, paddingTop: 18, paddingBottom: 18, paddingLeft: 24,
      fontSize: 30, fontWeight: 700, color: ACCENT,
    }, size),
    ...values.map((v) =>
      el("div", {
        display: "flex", flex: 1, paddingTop: 18, paddingBottom: 18, paddingLeft: 24,
        fontSize: 30, color: "#374151",
      }, v)
    ),
  ]);
}

function sizeChartTree(input: { chart: SizeChart; title: string }): El {
  const { chart, title } = input;
  const note = chart.note && chart.note.trim() ? chart.note : DEFAULT_NOTE;

  return el("div", {
    display: "flex", flexDirection: "column", position: "relative", width: SIZE, height: SIZE,
    fontFamily: "Inter", backgroundColor: "#ffffff",
  }, [
    // Faixa de titulo no topo.
    el("div", {
      display: "flex", flexDirection: "column", width: "100%", paddingTop: 60, paddingBottom: 36,
      paddingLeft: 56, paddingRight: 56, backgroundColor: HEADER_BG,
    }, [
      el("div", { display: "flex", fontSize: 40, fontWeight: 700, color: "#ffffff", lineHeight: 1.15 }, title.toUpperCase()),
      el("div", { display: "flex", fontSize: 26, fontWeight: 400, color: "#d1d5db", marginTop: 10 }, "TABELA DE MEDIDAS"),
    ]),
    // Grade.
    el("div", {
      display: "flex", flexDirection: "column", marginTop: 48, marginLeft: 56, marginRight: 56,
      borderRadius: 12, borderWidth: 1, borderStyle: "solid", borderColor: BORDER_COLOR, overflow: "hidden",
    }, [
      headerRow(chart.columns),
      ...chart.rows.map((row, i) => dataRow(row.size, row.values, i % 2 === 1)),
    ]),
    // Rodape: observacao do operador ou frase padrao.
    el("div", {
      display: "flex", position: "absolute", bottom: 0, left: 0, width: SIZE, height: 96,
      alignItems: "center", justifyContent: "center", paddingLeft: 56, paddingRight: 56,
    }, [
      el("div", { display: "flex", fontSize: 22, color: "#6b7280", textAlign: "center" }, note),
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
