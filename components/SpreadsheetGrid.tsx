"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ClipboardPaste, Code2, Copy, Eraser, Layers, Plus, Table2, Trash2, Upload } from "lucide-react";
import { REQUIRED_SPREADSHEET_COLUMNS } from "@/lib/spreadsheet";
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

export function SpreadsheetGrid({ rows, onChange, onSourceChange, projectId }: { rows: SheetRow[]; onChange: (rows: SheetRow[]) => void; onSourceChange?: (source: string) => void; projectId?: string }) {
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

  function ingestText(text: string) {
    const current = readSavedMapping(projectId); // sempre o mais fresco (evita closure velha)
    const parsed = parseTableToCanonical(text, current);
    if (!parsed.rows.length) {
      setNotice("Nada reconhecido no conteudo colado.");
      return;
    }
    onChange(parsed.rows);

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
      onSourceChange?.("paste");
      ingestText(value);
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
    onSourceChange?.("csv");
    file.text().then(ingestText);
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
        const column = REQUIRED_SPREADSHEET_COLUMNS[colIndex + j];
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
        <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-medium hover:bg-slate-50">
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
        <Button variant="secondary" onClick={() => setShowVariation(true)}><Layers size={16} /> Gerar variacoes</Button>
        <div className="mx-1 h-6 w-px bg-slate-200" />
        <Button variant="ghost" onClick={addRow}><Plus size={16} /> Linha</Button>
        <Button variant="ghost" onClick={() => setShowText((value) => !value)}>
          {showText ? <><Table2 size={16} /> Ver como grade</> : <><Code2 size={16} /> Ver como texto</>}
        </Button>
        {rows.length > 0 && (
          <Button variant="ghost" className="text-red-600 hover:bg-red-50" onClick={clearAll}><Eraser size={16} /> Limpar</Button>
        )}
        <span className="ml-auto text-sm text-slate-500">
          {meaningful.length} linha(s){variationCount ? ` · ${variationCount} variacao(oes)` : ""}
        </span>
      </div>

      {notice && <p className="text-sm text-slate-600">{notice}</p>}

      <div className="flex items-center gap-2 text-xs">
        {mappingHasMatch(savedMapping) ? (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
              ✓ Ordem da planilha memorizada — pode colar so a linha do produto
            </span>
            <button type="button" className="text-slate-400 underline underline-offset-2 hover:text-slate-600" onClick={forgetMapping}>
              Esquecer
            </button>
          </>
        ) : (
          <span className="text-slate-400">Dica: cole UMA vez com o cabecalho para memorizar a ordem; depois cole so a linha do produto.</span>
        )}
      </div>

      {showText ? (
        <textarea
          className="focus-ring min-h-[320px] w-full resize-y rounded-[10px] border border-slate-200 bg-white px-3 py-2 font-mono text-sm"
          value={rowsToTsv(rows)}
          onChange={(event) => {
            const parsed = parseTableToCanonical(event.target.value);
            onChange(parsed.rows);
          }}
          placeholder={REQUIRED_SPREADSHEET_COLUMNS.join("\t")}
        />
      ) : rows.length === 0 ? (
        <div className="rounded-[10px] border-2 border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center">
          <Table2 className="mx-auto mb-2 text-slate-400" size={28} />
          <p className="text-sm font-medium text-slate-700">Cole, arraste ou envie um CSV</p>
          <p className="mt-1 text-sm text-slate-500">Ou adicione uma linha em branco / gere variacoes para comecar.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={addRow}><Plus size={16} /> Adicionar linha</Button>
            <Button variant="secondary" onClick={() => setShowVariation(true)}><Layers size={16} /> Gerar variacoes</Button>
          </div>
        </div>
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded-[10px] border border-slate-200">
          <table className="border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-100 text-xs uppercase text-slate-500">
              <tr>
                <th className="sticky left-0 z-20 w-10 border-b border-r border-slate-200 bg-slate-100 px-2 py-2 text-center">#</th>
                {REQUIRED_SPREADSHEET_COLUMNS.map((column) => (
                  <th key={column} className="border-b border-r border-slate-200 px-2 py-2 font-semibold" style={{ minWidth: columnWidth(column) }} title={column}>
                    {SHORT_LABELS[column] ?? column}
                  </th>
                ))}
                <th className="border-b border-slate-200 px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => {
                const kind = relationKind(row);
                const isVariation = kind === "variation";
                return (
                  <tr key={rowIndex} className={isVariation ? "bg-violet-50/40" : undefined}>
                    <td className={`sticky left-0 z-10 border-b border-r border-slate-200 px-2 py-1 text-center text-xs text-slate-400 ${isVariation ? "bg-violet-50" : "bg-white"}`}>
                      {isVariation ? <span title="Variacao" className="font-semibold text-violet-500">↳</span> : rowIndex + 1}
                    </td>
                    {REQUIRED_SPREADSHEET_COLUMNS.map((column, colIndex) => (
                      <td key={column} className="border-b border-r border-slate-200 p-0" style={{ minWidth: columnWidth(column) }}>
                        {column === TIPO_COLUMN ? (
                          <select
                            className="h-8 w-full border-0 bg-transparent px-2 text-sm outline-none focus:bg-blue-50"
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
                              className="h-8 w-full border-0 bg-transparent px-2 pr-6 text-sm outline-none focus:bg-blue-50"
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
                                className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 group-hover/cell:block"
                              >
                                <ArrowDownToLine size={12} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="border-b border-slate-200 px-1 py-1 align-middle whitespace-nowrap">
                      <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => duplicateRow(rowIndex)} title="Duplicar linha" aria-label="Duplicar linha">
                        <Copy size={14} />
                      </button>
                      <button type="button" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => deleteRow(rowIndex)} title="Remover linha" aria-label="Remover linha">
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
