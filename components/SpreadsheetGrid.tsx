"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ClipboardPaste, Code2, Copy, Eraser, Layers, Plus, Redo2, Table2, Trash2, Undo2, Upload } from "lucide-react";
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
import { useSpreadsheetSelection } from "@/components/useSpreadsheetSelection";
import { containsCell } from "@/lib/spreadsheet-selection";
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
  const [variationKey, setVariationKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedMapping, setSavedMapping] = useState<ColumnMapping | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const grid = useSpreadsheetSelection({ rows, columns, onChange, onNotice: setNotice });

  // Carrega o mapa memorizado (so existe no browser) depois da hidratacao.
  useEffect(() => {
    setSavedMapping(readSavedMapping(projectId));
  }, [projectId]);

  function forgetMapping() {
    writeSavedMapping(null, projectId);
    setSavedMapping(null);
    setNotice("Ordem da planilha esquecida. Cole novamente com o cabecalho para memorizar outra ordem.");
  }

  // Preenche a coluna desta linha para baixo com o mesmo valor (tipo "puxar"
  // do Excel). Util para estoque/marca/NCM iguais em varios produtos.
  function fillDown(rowIndex: number, column: string) {
    const value = rows[rowIndex]?.[column] ?? "";
    grid.changeRows(rows.map((row, index) => (index >= rowIndex ? { ...row, [column]: value } : row)));
    setNotice(`"${SHORT_LABELS[column] ?? column}" preenchido para baixo a partir da linha ${rowIndex + 1}.`);
  }

  function addRow() {
    grid.changeRows([...rows, emptyCanonicalRow()]);
  }

  function duplicateRow(rowIndex: number) {
    const copy = { ...rows[rowIndex] };
    grid.changeRows([...rows.slice(0, rowIndex + 1), copy, ...rows.slice(rowIndex + 1)]);
  }

  function deleteRow(rowIndex: number) {
    grid.changeRows(rows.filter((_, index) => index !== rowIndex));
  }

  function clearAll() {
    grid.changeRows([]);
    setNotice(null);
  }

  function ingestText(text: string, source?: string) {
    const current = readSavedMapping(projectId); // sempre o mais fresco (evita closure velha)
    const parsed = parseTableToCanonical(text, current);
    if (!parsed.rows.length) {
      setNotice("Nada reconhecido no conteudo colado.");
      return;
    }
    grid.changeRows(parsed.rows);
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
        <Button variant="ghost" disabled={!grid.canUndo} onClick={grid.undo} title="Desfazer (Ctrl/Cmd+Z)"><Undo2 size={16} /> Desfazer</Button>
        <Button variant="ghost" disabled={!grid.canRedo} onClick={grid.redo} title="Refazer (Ctrl/Cmd+Shift+Z)"><Redo2 size={16} /> Refazer</Button>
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

      {notice && <p role="status" className="text-sm" style={{ color: "var(--muted)" }}>{notice}</p>}

      <p id="import-grid-help" className="text-xs" style={{ color: "var(--muted)" }}>Arraste ou use Shift para selecionar. Ctrl/Cmd+C copia; Ctrl/Cmd+V cola; Delete limpa; Ctrl/Cmd+Z desfaz. Setas, Tab e Enter navegam. Duplo clique, F2 ou digitação editam; Escape cancela a edição.</p>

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
            grid.changeRows(parsed.rows);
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
          <table ref={grid.tableRef} role="grid" aria-label="Planilha de importação" aria-describedby="import-grid-help" aria-multiselectable="true" aria-rowcount={rows.length + 1} aria-colcount={columns.length + 2} className="border-collapse text-left text-sm" onKeyDown={grid.onKeyDown} onCopy={grid.onCopy} onPaste={grid.onPaste}>
            <thead className="sticky top-0 z-10 text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th scope="col" className="sticky left-0 z-20 w-10 border-b border-r px-2 py-2 text-center" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>#</th>
                {columns.map((column) => (
                  <th scope="col" key={column} className="border-b border-r px-2 py-2 font-semibold" style={{ minWidth: columnWidth(column), borderColor: "var(--line)" }} title={column}>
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
                    aria-rowindex={rowIndex + 2}
                    className={!isVariation ? "hover:bg-[color:var(--line)]" : undefined}
                    style={isVariation ? { background: "color-mix(in srgb, var(--info) 8%, transparent)" } : undefined}
                  >
                    <td
                      role="rowheader"
                      className="sticky left-0 z-10 border-b border-r px-2 py-1 text-center text-xs"
                      style={{
                        borderColor: "var(--line)",
                        color: "var(--muted)",
                        background: isVariation ? "color-mix(in srgb, var(--info) 12%, var(--panel))" : "var(--panel)"
                      }}
                    >
                      {isVariation ? <span title="Variação" className="font-semibold" style={{ color: "var(--info)" }}>↳</span> : rowIndex + 1}
                    </td>
                    {columns.map((column, colIndex) => {
                      const cell = { row: rowIndex, col: colIndex };
                      const { editing, ...editorProps } = grid.editorProps(cell);
                      const active = grid.selection.anchor.row === rowIndex && grid.selection.anchor.col === colIndex;
                      const selected = containsCell(grid.selection, cell);
                      const multiline = column === "Principais informações do produto" || String(row[column] ?? "").includes("\n");
                      const fieldClass = "min-h-8 w-full border-0 bg-transparent px-2 pr-6 py-1 text-sm outline-none";
                      return (
                        <td
                          key={column}
                          {...grid.cellProps(cell)}
                          className="border-b border-r p-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--neon)]"
                          style={{
                            minWidth: columnWidth(column), borderColor: "var(--line)",
                            background: selected ? "color-mix(in srgb, var(--info) 16%, var(--panel))" : undefined,
                            boxShadow: active ? "inset 0 0 0 2px var(--neon)" : undefined
                          }}
                        >
                          {column === TIPO_COLUMN ? (
                            <select
                              {...editorProps}
                              aria-label={`Linha ${rowIndex + 1}, ${column}`}
                              aria-readonly={!editing}
                              className={fieldClass}
                              style={{ color: "var(--ink)", pointerEvents: editing ? "auto" : "none" }}
                            >
                              <option value="">—</option>
                              {TIPO_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                              {editorProps.value && !TIPO_OPTIONS.includes(editorProps.value) && <option value={editorProps.value}>{editorProps.value}</option>}
                            </select>
                          ) : (
                            <div className="group/cell relative">
                              {multiline ? (
                                <textarea
                                  {...editorProps}
                                  aria-label={`Linha ${rowIndex + 1}, ${column}`}
                                  className={`${fieldClass} block resize-y`}
                                  rows={editing ? 3 : 1}
                                  style={{ color: "var(--ink)" }}
                                  readOnly={!editing}
                                />
                              ) : (
                                <input
                                  {...editorProps}
                                  aria-label={`Linha ${rowIndex + 1}, ${column}`}
                                  className={fieldClass}
                                  style={{ color: "var(--ink)" }}
                                  readOnly={!editing}
                                />
                              )}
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
                      );
                    })}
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

      {/* Sempre montado (so escondido): fechar no X preserva o rascunho; so zera apos adicionar a grade. */}
      <div hidden={!showVariation}>
        <VariationBuilder
          key={variationKey}
          onClose={() => setShowVariation(false)}
          onAppendRows={(newRows) => {
            const base = rows.filter((row) => !isRowEmpty(row));
            grid.changeRows([...base, ...newRows]);
            setShowVariation(false);
            setVariationKey((k) => k + 1);
            setNotice(`Adicionado: 1 pai + ${newRows.length - 1} variacao(oes) na grade.`);
          }}
        />
      </div>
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
