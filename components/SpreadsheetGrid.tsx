"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ClipboardPaste, Code2, Copy, Eraser, Layers, Plus, Table2, Trash2, Upload } from "lucide-react";
import { REQUIRED_SPREADSHEET_COLUMNS, SHEET_PARENT_SKU_COLUMN } from "@/lib/spreadsheet";
import {
  emptyCanonicalRow,
  isRowEmpty,
  mappingHasMatch,
  parseTableToCanonical,
  readSavedMapping,
  rowsToTsv,
  writeSavedMapping,
  type ColumnMapping,
  type SheetRow
} from "@/lib/spreadsheet-grid";
import { VariationBuilder } from "@/components/VariationBuilder";
import { Chip } from "@/components/hud";
import { Button } from "@/components/ui";

// Rotulos curtos para o cabecalho da grade (o nome canonico completo fica no title).
const SHORT_LABELS: Record<string, string> = {
  "Tipo de Produto": "Tipo",
  "Código SKU": "SKU",
  "Nome do Produto": "Nome",
  "NCM": "NCM",
  "Unidade": "Un.",
  "Preço": "Preço",
  "Estoque": "Estoque",
  "Peso líquido (Kg)": "P. líq (Kg)",
  "Peso bruto (Kg)": "P. bruto (Kg)",
  "GTIN/EAN (Código de Barras)": "GTIN/EAN",
  "Largura do Produto Embalado(cm)": "Larg (cm)",
  "Altura do Produto Embalado(cm)": "Alt (cm)",
  "Profundidade do produto Embalado(cm)": "Prof (cm)",
  "Marca do produto": "Marca",
  "Principais informações do produto": "Informações",
  "LinkAnuncio": "Link"
};

const WIDE_COLUMNS = new Set(["Nome do Produto", "Principais informações do produto", "LinkAnuncio"]);
const TIPO_COLUMN = "Tipo de Produto";
const TIPO_OPTIONS = ["Produto Principal", "Variação", "Produto Simples"];

function columnWidth(column: string) {
  if (column === TIPO_COLUMN) return 150;
  if (WIDE_COLUMNS.has(column)) return 260;
  return 120;
}

function relationKind(row: SheetRow): "parent" | "variation" | "simple" | "other" {
  const text = String(row[TIPO_COLUMN] ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  if (text === "produto principal" || text === "parent") return "parent";
  if (text === "variacao" || text === "variation") return "variation";
  if (text === "produto simples" || text === "simple") return "simple";
  return "other";
}

export function SpreadsheetGrid({ rows, onChange, onSourceChange, projectId, showParentSku = false }: { rows: SheetRow[]; onChange: (rows: SheetRow[]) => void; onSourceChange?: (source: string) => void; projectId?: string; showParentSku?: boolean }) {
  const columns = showParentSku ? [...REQUIRED_SPREADSHEET_COLUMNS.slice(0,2), SHEET_PARENT_SKU_COLUMN, ...REQUIRED_SPREADSHEET_COLUMNS.slice(2)] : REQUIRED_SPREADSHEET_COLUMNS;
  const [showText, setShowText] = useState(false);
  const [showVariation, setShowVariation] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedMapping, setSavedMapping] = useState<ColumnMapping | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Carrega o mapa memorizado (so existe no browser) depois da hidratacao.
  useEffect(() => {
    setSavedMapping(readSavedMapping(projectId));
  }, [projectId]);

  function forgetMapping() {
    writeSavedMapping(null, projectId);
    setSavedMapping(null);
    setNotice("Ordem da planilha esquecida. Cole novamente com o cabecalho para memorizar outra ordem.");
  }

  function setCell(rowIndex: number, column: string, value: string) {
    onChange(rows.map((row, index) => (index === rowIndex ? { ...row, [column]: value } : row)));
  }

  // Preenche a coluna desta linha para baixo com o mesmo valor (tipo "puxar"
  // do Excel). Util para estoque/marca/NCM iguais em varios produtos.
  function fillDown(rowIndex: number, column: string) {
    const value = rows[rowIndex]?.[column] ?? "";
    onChange(rows.map((row, index) => (index >= rowIndex ? { ...row, [column]: value } : row)));
    setNotice(`"${SHORT_LABELS[column] ?? column}" preenchido para baixo a partir da linha ${rowIndex + 1}.`);
  }

  function addRow() {
    onChange([...rows, emptyCanonicalRow()]);
  }

  function duplicateRow(rowIndex: number) {
    const copy = { ...rows[rowIndex] };
    onChange([...rows.slice(0, rowIndex + 1), copy, ...rows.slice(rowIndex + 1)]);
  }

  function deleteRow(rowIndex: number) {
    onChange(rows.filter((_, index) => index !== rowIndex));
  }

  function clearAll() {
    onChange([]);
    setNotice(null);
  }

  function ingestText(text: string, source?: string) {
    const current = readSavedMapping(projectId); // sempre o mais fresco (evita closure velha)
    const parsed = parseTableToCanonical(text, current);
    if (!parsed.rows.length) {
      setNotice("Nada reconhecido no conteudo colado.");
      return;
    }
    onChange(parsed.rows);
    if (source) onSourceChange?.(source);

    const parts = [`${parsed.rows.length} linha(s) carregada(s)`];
    if (parsed.recognizedHeader && mappingHasMatch(parsed.mapping)) {
      // Aprendeu a ordem deste cabecalho: memoriza para os proximos colares.
      writeSavedMapping(parsed.mapping, projectId);
      setSavedMapping(parsed.mapping);
      parts.push("ordem das colunas memorizada — da proxima vez cole so a linha do produto (sem cabecalho)");
    } else if (parsed.usedSavedMapping) {
      parts.push("colunas casadas pela ordem memorizada da sua planilha");
    } else if (!parsed.recognizedHeader) {
      parts.push("sem cabecalho e sem ordem memorizada — colunas por posicao. Cole UMA vez COM o cabecalho para memorizar a ordem");
    }
    if (parsed.unmapped.length) parts.push(`colunas ignoradas: ${parsed.unmapped.join(", ")}`);
    setNotice(parts.join(" · "));
  }

  async function pasteFromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      ingestText(value, "paste");
    } catch {
      setNotice("Nao consegui ler a area de transferencia. Cole dentro de uma celula ou use 'ver como texto'.");
    }
  }

  function loadFile(file?: File) {
    if (!file) return;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      setNotice("Arquivo Excel nao e suportado: exporte/salve como CSV e tente de novo (ou copie e cole as celulas).");
      return;
    }
    lerTextoDoArquivo(file).then(value => ingestText(value, "csv")).catch(() => setNotice("Não foi possível ler o arquivo. Tente novamente."));
  }

  // Colar um bloco (multi-celula) a partir de uma celula: expande para a direita
  // e para baixo, criando linhas conforme necessario — comportamento tipo Sheets.
  function handleCellPaste(event: React.ClipboardEvent, rowIndex: number, colIndex: number) {
    const text = event.clipboardData.getData("text");
    if (!text.includes("\t") && !text.includes("\n")) return; // valor unico: deixa o paste padrao
    event.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    const matrix = lines.map((line) => line.split("\t"));

    const next = rows.map((row) => ({ ...row }));
    matrix.forEach((cells, i) => {
      const targetRow = rowIndex + i;
      while (next.length <= targetRow) next.push(emptyCanonicalRow());
      cells.forEach((value, j) => {
        const column = columns[colIndex + j];
        if (column) next[targetRow][column] = String(value).trim();
      });
    });
    onChange(next);
  }

  const meaningful = rows.filter((row) => !isRowEmpty(row));
  const variationCount = rows.filter((row) => relationKind(row) === "variation").length;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={pasteFromClipboard}><ClipboardPaste size={16} /> Colar planilha</Button>
        <label
          className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border px-4 text-sm font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
        >
          <Upload size={16} /> Enviar CSV
          <input
            ref={fileInputRef}
            className="hidden"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            onChange={(event) => {
              loadFile(event.target.files?.[0]);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          />
        </label>
        <Button variant="secondary" onClick={() => setShowVariation(true)}><Layers size={16} /> Gerar variações</Button>
        <div className="mx-1 h-6 w-px" style={{ background: "var(--line)" }} />
        <Button variant="ghost" onClick={addRow}><Plus size={16} /> Linha</Button>
        <Button variant="ghost" onClick={() => setShowText((value) => !value)}>
          {showText ? <><Table2 size={16} /> Ver como grade</> : <><Code2 size={16} /> Ver como texto</>}
        </Button>
        {rows.length > 0 && (
          <Button
            variant="ghost"
            style={{ color: "var(--danger)" }}
            onClick={clearAll}
          >
            <Eraser size={16} /> Limpar
          </Button>
        )}
        <span className="ml-auto text-sm" style={{ color: "var(--muted)" }}>
          {meaningful.length} linha(s){variationCount ? ` · ${variationCount} variacao(oes)` : ""}
        </span>
      </div>

      {notice && <p className="text-sm" style={{ color: "var(--muted)" }}>{notice}</p>}

      <div className="flex items-center gap-2 text-xs">
        {mappingHasMatch(savedMapping) ? (
          <>
            <Chip tone="ok">✓ Ordem da planilha memorizada — pode colar só a linha do produto</Chip>
            <button
              type="button"
              className="underline underline-offset-2"
              style={{ color: "var(--muted)" }}
              onClick={forgetMapping}
            >
              Esquecer
            </button>
          </>
        ) : (
          <span style={{ color: "var(--muted)" }}>Dica: cole UMA vez com o cabecalho para memorizar a ordem; depois cole so a linha do produto.</span>
        )}
      </div>

      {showText ? (
        <textarea
          className="focus-ring min-h-[320px] w-full resize-y rounded-control border px-3 py-2 font-mono text-sm"
          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
          aria-label="Conteúdo da planilha"
          value={rowsToTsv(rows, columns)}
          onChange={(event) => {
            const parsed = parseTableToCanonical(event.target.value);
            onChange(parsed.rows);
          }}
          placeholder={columns.join("\t")}
        />
      ) : rows.length === 0 ? (
        <div className="rounded-control border-2 border-dashed px-6 py-12 text-center" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
          <Table2 className="mx-auto mb-2" size={28} style={{ color: "var(--muted)" }} />
          <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>Cole, arraste ou envie um CSV</p>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Ou adicione uma linha em branco / gere variações para comecar.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={addRow}><Plus size={16} /> Adicionar linha</Button>
            <Button variant="secondary" onClick={() => setShowVariation(true)}><Layers size={16} /> Gerar variações</Button>
          </div>
        </div>
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded-card border" style={{ borderColor: "var(--line)" }}>
          <table className="border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th className="sticky left-0 z-20 w-10 border-b border-r px-2 py-2 text-center" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>#</th>
                {columns.map((column) => (
                  <th key={column} className="border-b border-r px-2 py-2 font-semibold" style={{ minWidth: columnWidth(column), borderColor: "var(--line)" }} title={column}>
                    {SHORT_LABELS[column] ?? column}
                  </th>
                ))}
                <th className="border-b px-2 py-2" style={{ borderColor: "var(--line)" }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => {
                const kind = relationKind(row);
                const isVariation = kind === "variation";
                return (
                  <tr
                    key={rowIndex}
                    className={!isVariation ? "hover:bg-[color:var(--line)]" : undefined}
                    style={isVariation ? { background: "color-mix(in srgb, var(--info) 8%, transparent)" } : undefined}
                  >
                    <td
                      className="sticky left-0 z-10 border-b border-r px-2 py-1 text-center text-xs"
                      style={{
                        borderColor: "var(--line)",
                        color: "var(--muted)",
                        background: isVariation ? "color-mix(in srgb, var(--info) 12%, var(--panel))" : "var(--panel)"
                      }}
                    >
                      {isVariation ? <span title="Variação" className="font-semibold" style={{ color: "var(--info)" }}>↳</span> : rowIndex + 1}
                    </td>
                    {columns.map((column, colIndex) => (
                      <td key={column} className="border-b border-r p-0" style={{ minWidth: columnWidth(column), borderColor: "var(--line)" }}>
                        {column === TIPO_COLUMN ? (
                          <select
                            aria-label={`Linha ${rowIndex + 1}, ${column}`}
                            className="h-8 w-full border-0 bg-transparent px-2 text-sm outline-none focus-visible:bg-[color:var(--line)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--neon)]"
                            style={{ color: "var(--ink)" }}
                            value={row[column] ?? ""}
                            onChange={(event) => setCell(rowIndex, column, event.target.value)}
                          >
                            <option value="">—</option>
                            {TIPO_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                            {row[column] && !TIPO_OPTIONS.includes(row[column]) && <option value={row[column]}>{row[column]}</option>}
                          </select>
                        ) : (
                          <div className="group/cell relative">
                            <input
                              aria-label={`Linha ${rowIndex + 1}, ${column}`}
                              className="h-8 w-full border-0 bg-transparent px-2 pr-6 text-sm outline-none focus-visible:bg-[color:var(--line)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--neon)]"
                              style={{ color: "var(--ink)" }}
                              value={row[column] ?? ""}
                              onChange={(event) => setCell(rowIndex, column, event.target.value)}
                              onPaste={(event) => handleCellPaste(event, rowIndex, colIndex)}
                            />
                            {rowIndex < rows.length - 1 && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => fillDown(rowIndex, column)}
                                title="Preencher esta coluna para baixo com este valor"
                                aria-label="Preencher para baixo"
                                className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 rounded p-0.5 hover:bg-[color:var(--line)] group-hover/cell:block"
                                style={{ color: "var(--muted)" }}
                              >
                                <ArrowDown size={12} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="border-b px-1 py-1 align-middle whitespace-nowrap" style={{ borderColor: "var(--line)" }}>
                      <button
                        type="button"
                        className="rounded p-1 hover:bg-[color:var(--line)]"
                        style={{ color: "var(--muted)" }}
                        onClick={() => duplicateRow(rowIndex)}
                        title="Duplicar linha"
                        aria-label="Duplicar linha"
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        className="rounded p-1 hover:bg-[color:var(--line)]"
                        style={{ color: "var(--muted)" }}
                        onMouseEnter={(event) => (event.currentTarget.style.color = "var(--danger)")}
                        onMouseLeave={(event) => (event.currentTarget.style.color = "var(--muted)")}
                        onClick={() => deleteRow(rowIndex)}
                        title="Remover linha"
                        aria-label="Remover linha"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!showText && rows.length > 0 && (
        <div>
          <Button variant="secondary" onClick={addRow}><Plus size={16} /> Adicionar linha</Button>
        </div>
      )}

      {showVariation && (
        <VariationBuilder
          onClose={() => setShowVariation(false)}
          onAppendRows={(newRows) => {
            const base = rows.filter((row) => !isRowEmpty(row));
            onChange([...base, ...newRows]);
            setShowVariation(false);
            setNotice(`Adicionado: 1 pai + ${newRows.length - 1} variacao(oes) na grade.`);
          }}
        />
      )}
    </div>
  );
}

// CSV exportado do Excel no Brasil sai em Windows-1252, e file.text() decodifica
// SEMPRE como UTF-8: todo acento virava lixo na planilha inteira (nome, marca,
// descricao e a coluna de tipo - "Variação" chegou como "Varia??o" em 190
// produtos). Tenta UTF-8 no modo estrito e so cai pro 1252 quando os bytes nao
// sao UTF-8 valido, pra nao estragar arquivo que ja vem certo.
async function lerTextoDoArquivo(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
