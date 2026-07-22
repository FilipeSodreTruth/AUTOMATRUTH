"use client";

import { useState } from "react";
import { ArrowDown, Layers, Plus, Trash2, Wand2, X } from "lucide-react";
import { Button, Input, Textarea } from "@/components/ui";
import { Panel } from "@/components/hud";
import { emptyCanonicalRow, type SheetRow } from "@/lib/spreadsheet-grid";

type VariationRow = {
  sku: string;
  values: Record<string, string>;
  estoque: string;
  preco: string;
  gtin: string;
};

// Montador de produto com variacoes: preenche o pai uma vez, lista as
// variacoes numa tabela (SKU do cliente + valor de cada atributo) e adiciona as
// linhas (pai + variacoes) direto na grade de importacao.
export function VariationBuilder({ onAppendRows, onClose }: { onAppendRows: (rows: SheetRow[]) => void; onClose: () => void }) {
  const [parent, setParent] = useState({
    sku: "",
    nome: "",
    preco: "",
    estoque: "",
    ncm: "",
    marca: "",
    gtin: "",
    pesoLiquido: "",
    pesoBruto: "",
    largura: "",
    altura: "",
    profundidade: "",
    link: "",
    infos: ""
  });
  // Sem atributo padrao: o usuario escolhe (Cor, Tamanho, Sabor, Voltagem...).
  const [attrKeys, setAttrKeys] = useState<string[]>([]);
  const [newKey, setNewKey] = useState("");
  const [rows, setRows] = useState<VariationRow[]>([emptyRow([])]);
  const [gradeValues, setGradeValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  function emptyRowLocal() {
    return emptyRow(attrKeys);
  }

  function setParentField(field: keyof typeof parent, value: string) {
    setParent((prev) => ({ ...prev, [field]: value }));
  }

  function addKey() {
    const key = newKey.trim().replace(/[:;,]/g, "");
    if (!key || attrKeys.some((existing) => existing.toLowerCase() === key.toLowerCase())) return;
    setAttrKeys((prev) => [...prev, key]);
    setNewKey("");
  }

  function removeKey(key: string) {
    setAttrKeys((prev) => prev.filter((item) => item !== key));
    setRows((prev) => prev.map((row) => {
      const values = { ...row.values };
      delete values[key];
      return { ...row, values };
    }));
  }

  function setRowValue(index: number, patch: Partial<VariationRow>) {
    setRows((prev) => prev.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }

  function setRowAttr(index: number, key: string, value: string) {
    setRows((prev) =>
      prev.map((row, rowIndex) => (rowIndex === index ? { ...row, values: { ...row.values, [key]: value } } : row))
    );
  }

  // "Puxar para baixo" (como no Excel): copia o valor desta celula para as linhas abaixo.
  function fillDown(index: number, field: "estoque" | "preco" | "gtin") {
    setRows((prev) => {
      const value = prev[index]?.[field] ?? "";
      return prev.map((row, i) => (i > index ? { ...row, [field]: value } : row));
    });
  }

  // Gera combinacoes a partir de listas de valores (ex. Cor: Preto, Rose / Tamanho: P,M,G).
  function generateGrid() {
    const lists = attrKeys.map((key) => ({
      key,
      values: String(gradeValues[key] ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    }));
    if (lists.some((list) => !list.values.length)) {
      setMessage({ type: "error", text: "Preencha os valores de todos os atributos para gerar a grade." });
      return;
    }
    let combos: Array<Record<string, string>> = [{}];
    for (const list of lists) {
      combos = combos.flatMap((combo) => list.values.map((value) => ({ ...combo, [list.key]: value })));
    }
    const generated = combos.map((values) => ({
      sku: parent.sku ? `${parent.sku}-${Object.values(values).map(skuPart).filter(Boolean).join("-")}` : "",
      values,
      estoque: "",
      preco: "",
      gtin: ""
    }));
    setRows(generated);
    setMessage({ type: "success", text: `${generated.length} variacoes geradas. Ajuste os SKUs do cliente se precisar.` });
  }

  function appendToSheet() {
    if (!parent.sku.trim() || !parent.nome.trim()) {
      setMessage({ type: "error", text: "Preencha pelo menos SKU e nome do produto principal." });
      return;
    }
    const validRows = rows.filter((row) => attrKeys.some((key) => String(row.values[key] ?? "").trim()));
    if (!validRows.length) {
      setMessage({ type: "error", text: "Adicione pelo menos uma variacao com atributo preenchido." });
      return;
    }
    const missingSku = validRows.filter((row) => !row.sku.trim()).length;
    if (missingSku) {
      setMessage({ type: "error", text: `${missingSku} variacao(oes) sem SKU. Preencha antes de adicionar.` });
      return;
    }

    const out: SheetRow[] = [];
    out.push(parentToRow(parent));
    for (const row of validRows) {
      const nome = attrKeys
        .map((key) => ({ key, value: String(row.values[key] ?? "").trim() }))
        .filter((item) => item.value)
        .map((item) => `${item.key}:${item.value}`)
        .join(";");
      out.push(variationToRow(parent, { sku: row.sku, nome, preco: row.preco, estoque: row.estoque, gtin: row.gtin }));
    }

    onAppendRows(out);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ background: "var(--overlay)" }} onClick={onClose}>
      <Panel
        variant="flat"
        className="w-full max-w-5xl p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-2">
          <Layers size={18} style={{ color: "var(--muted)" }} />
          <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Gerar variações</h2>
          <button
            type="button"
            className="rounded-full p-1 hover:bg-[color:var(--line)]"
            style={{ color: "var(--muted)" }}
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <p className="mb-2 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Produto principal (o anúncio)</p>
        <div className="mb-2 grid gap-2 sm:grid-cols-4">
          <Input value={parent.sku} onChange={(e) => setParentField("sku", e.target.value)} placeholder="SKU do pai *" />
          <Input className="sm:col-span-3" value={parent.nome} onChange={(e) => setParentField("nome", e.target.value)} placeholder="Nome do produto (sem cor/tamanho) *" />
          <Input value={parent.preco} onChange={(e) => setParentField("preco", e.target.value)} placeholder="Preço (R$)" />
          <Input value={parent.ncm} onChange={(e) => setParentField("ncm", e.target.value)} placeholder="NCM" />
          <Input value={parent.marca} onChange={(e) => setParentField("marca", e.target.value)} placeholder="Marca" />
          <Input value={parent.estoque} onChange={(e) => setParentField("estoque", e.target.value)} placeholder="Estoque do pai (vazio = abstrato)" />
          <Input value={parent.pesoLiquido} onChange={(e) => setParentField("pesoLiquido", e.target.value)} placeholder="Peso liq. (Kg)" />
          <Input value={parent.pesoBruto} onChange={(e) => setParentField("pesoBruto", e.target.value)} placeholder="Peso bruto (Kg)" />
          <Input value={parent.largura} onChange={(e) => setParentField("largura", e.target.value)} placeholder="Largura (cm)" />
          <Input value={parent.altura} onChange={(e) => setParentField("altura", e.target.value)} placeholder="Altura (cm)" />
          <Input value={parent.profundidade} onChange={(e) => setParentField("profundidade", e.target.value)} placeholder="Profundidade (cm)" />
          <Input value={parent.gtin} onChange={(e) => setParentField("gtin", e.target.value)} placeholder="GTIN/EAN" />
          <Input className="sm:col-span-2" value={parent.link} onChange={(e) => setParentField("link", e.target.value)} placeholder="LinkAnuncio (opcional)" />
        </div>
        <Textarea
          className="mb-4 min-h-20 w-full text-sm"
          value={parent.infos}
          onChange={(e) => setParentField("infos", e.target.value)}
          placeholder="Principais informações do produto (medidas, material, texto comercial)..."
        />

        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Atributos da variação:</p>
          {attrKeys.map((key) => (
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
              style={{ background: "var(--line)", color: "var(--ink)" }}
            >
              {key}
              <button
                type="button"
                style={{ color: "var(--muted)" }}
                onMouseEnter={(event) => (event.currentTarget.style.color = "var(--danger)")}
                onMouseLeave={(event) => (event.currentTarget.style.color = "var(--muted)")}
                onClick={() => removeKey(key)}
                aria-label={`Remover ${key}`}
              >
                <Trash2 size={11} />
              </button>
            </span>
          ))}
          {attrKeys.length === 0 && <span className="text-xs" style={{ color: "var(--muted)" }}>Escolha o atributo (ex.: Cor, Tamanho, Sabor, Voltagem)</span>}
          <Input
            className="h-8 w-36 text-xs"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addKey();
              }
            }}
            placeholder="Ex.: Cor, Tamanho"
          />
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={addKey}><Plus size={13} /> Atributo</Button>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-card border p-3" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
          <p className="w-full text-xs" style={{ color: "var(--muted)" }}>Gerar grade (opcional): liste os valores separados por virgula e gere as combinacoes — depois ajuste os SKUs.</p>
          {attrKeys.map((key) => (
            <Input
              key={key}
              className="h-9 w-44 text-xs"
              value={gradeValues[key] ?? ""}
              onChange={(e) => setGradeValues((prev) => ({ ...prev, [key]: e.target.value }))}
              placeholder={`${key}: Preto, Rose, Pink`}
            />
          ))}
          <Button variant="secondary" className="h-9" onClick={generateGrid}><Wand2 size={14} /> Gerar combinacoes</Button>
        </div>

        <div className="overflow-auto rounded-card border" style={{ borderColor: "var(--line)" }}>
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th className="px-2 py-2">SKU da variação *</th>
                {attrKeys.map((key) => <th key={key} className="px-2 py-2">{key}</th>)}
                <th className="px-2 py-2">Estoque</th>
                <th className="px-2 py-2">Preço (vazio = herda)</th>
                <th className="px-2 py-2">GTIN</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--line)]">
              {rows.map((row, index) => (
                <tr key={index}>
                  <td className="px-2 py-1.5"><Input className="h-8 text-xs" value={row.sku} onChange={(e) => setRowValue(index, { sku: e.target.value })} placeholder="SKU do cliente" /></td>
                  {attrKeys.map((key) => (
                    <td key={key} className="px-2 py-1.5">
                      <Input className="h-8 text-xs" value={row.values[key] ?? ""} onChange={(e) => setRowAttr(index, key, e.target.value)} placeholder={key} />
                    </td>
                  ))}
                  <td className="px-2 py-1.5"><FillCell show={index < rows.length - 1} onFill={() => fillDown(index, "estoque")}><Input className="h-8 w-20 pr-5 text-xs" value={row.estoque} onChange={(e) => setRowValue(index, { estoque: e.target.value })} /></FillCell></td>
                  <td className="px-2 py-1.5"><FillCell show={index < rows.length - 1} onFill={() => fillDown(index, "preco")}><Input className="h-8 w-24 pr-5 text-xs" value={row.preco} onChange={(e) => setRowValue(index, { preco: e.target.value })} /></FillCell></td>
                  <td className="px-2 py-1.5"><FillCell show={index < rows.length - 1} onFill={() => fillDown(index, "gtin")}><Input className="h-8 w-32 pr-5 text-xs" value={row.gtin} onChange={(e) => setRowValue(index, { gtin: e.target.value })} /></FillCell></td>
                  <td className="px-2 py-1.5 text-right">
                    <button
                      type="button"
                      style={{ color: "var(--muted)" }}
                      onMouseEnter={(event) => (event.currentTarget.style.color = "var(--danger)")}
                      onMouseLeave={(event) => (event.currentTarget.style.color = "var(--muted)")}
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                      aria-label="Remover linha"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setRows((prev) => [...prev, emptyRowLocal()])}><Plus size={14} /> Adicionar variação</Button>
          <Button onClick={appendToSheet}><Layers size={15} /> Adicionar a grade</Button>
          {message && (
            <span
              className="text-sm font-medium"
              style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}
            >
              {message.text}
            </span>
          )}
        </div>
      </Panel>
    </div>
  );
}

// Celula com botao "puxar para baixo" (seta) no hover - igual ao grid de importacao.
function FillCell({ show, onFill, children }: { show: boolean; onFill: () => void; children: React.ReactNode }) {
  return (
    <div className="group/cell relative inline-block">
      {children}
      {show && (
        <button
          type="button"
          tabIndex={-1}
          onClick={onFill}
          title="Preencher para baixo com este valor"
          aria-label="Preencher para baixo"
          className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 rounded p-0.5 hover:bg-[color:var(--line)] group-hover/cell:block"
          style={{ color: "var(--muted)" }}
        >
          <ArrowDown size={12} />
        </button>
      )}
    </div>
  );
}

function emptyRow(keys: string[]): VariationRow {
  return { sku: "", values: Object.fromEntries(keys.map((key) => [key, ""])), estoque: "", preco: "", gtin: "" };
}

function skuPart(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toUpperCase();
}

type ParentFields = {
  sku: string; nome: string; preco: string; estoque: string; ncm: string; marca: string;
  gtin: string; pesoLiquido: string; pesoBruto: string; largura: string; altura: string;
  profundidade: string; link: string; infos: string;
};

function parentToRow(parent: ParentFields): SheetRow {
  const row = emptyCanonicalRow();
  row["Tipo de Produto"] = "Produto Principal";
  row["Código SKU"] = parent.sku.trim();
  row["Nome do Produto"] = parent.nome.trim();
  row["NCM"] = parent.ncm.trim();
  row["Preço"] = parent.preco.trim();
  row["Estoque"] = parent.estoque.trim();
  row["Peso líquido (Kg)"] = parent.pesoLiquido.trim();
  row["Peso bruto (Kg)"] = parent.pesoBruto.trim();
  row["GTIN/EAN (Código de Barras)"] = parent.gtin.trim();
  row["Largura do Produto Embalado(cm)"] = parent.largura.trim();
  row["Altura do Produto Embalado(cm)"] = parent.altura.trim();
  row["Profundidade do produto Embalado(cm)"] = parent.profundidade.trim();
  row["Marca do produto"] = parent.marca.trim();
  row["Principais informações do produto"] = parent.infos.trim();
  row["LinkAnuncio"] = parent.link.trim();
  return row;
}

function variationToRow(parent: ParentFields, variation: { sku: string; nome: string; preco: string; estoque: string; gtin: string }): SheetRow {
  const row = emptyCanonicalRow();
  row["Tipo de Produto"] = "Variação";
  row["Código SKU"] = variation.sku.trim();
  row["Nome do Produto"] = variation.nome.trim();
  // Pesos/medidas/marca/NCM herdam do pai; preco/estoque/gtin sao da variacao.
  row["NCM"] = parent.ncm.trim();
  row["Preço"] = variation.preco.trim();
  row["Estoque"] = variation.estoque.trim();
  row["Peso líquido (Kg)"] = parent.pesoLiquido.trim();
  row["Peso bruto (Kg)"] = parent.pesoBruto.trim();
  row["GTIN/EAN (Código de Barras)"] = variation.gtin.trim();
  row["Largura do Produto Embalado(cm)"] = parent.largura.trim();
  row["Altura do Produto Embalado(cm)"] = parent.altura.trim();
  row["Profundidade do produto Embalado(cm)"] = parent.profundidade.trim();
  row["Marca do produto"] = parent.marca.trim();
  return row;
}
