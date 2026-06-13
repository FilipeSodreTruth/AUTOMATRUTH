"use client";

import { useState } from "react";
import { Layers, Plus, Trash2, Wand2 } from "lucide-react";
import { REQUIRED_SPREADSHEET_COLUMNS, normalizeHeader } from "@/lib/spreadsheet";
import { Button, Card, Input, Textarea } from "@/components/ui";

type VariationRow = {
  sku: string;
  values: Record<string, string>;
  estoque: string;
  preco: string;
  gtin: string;
};

// Montador de produto com variacoes: preenche o pai uma vez, lista as
// variacoes numa tabela (SKU do cliente + valor de cada atributo) e gera as
// linhas na planilha de importacao no formato esperado.
export function VariationBuilder({ text, onAppend }: { text: string; onAppend: (lines: string) => void }) {
  const [open, setOpen] = useState(false);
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
  const [attrKeys, setAttrKeys] = useState<string[]>(["Cor"]);
  const [newKey, setNewKey] = useState("");
  const [rows, setRows] = useState<VariationRow[]>([emptyRow(["Cor"])]);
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

    // So adiciona sobre planilha vazia ou com o cabecalho padrao do app.
    const existing = text.trim();
    if (existing) {
      const firstLine = existing.split(/\r?\n/)[0];
      const headers = firstLine.split("\t").map(normalizeHeader);
      const canonical = REQUIRED_SPREADSHEET_COLUMNS.map(normalizeHeader);
      const matches = canonical.every((column) => headers.includes(column)) && headers.length === canonical.length;
      if (!matches) {
        setMessage({
          type: "error",
          text: "O campo de planilha ja tem conteudo com colunas diferentes do padrao. Importe esse conteudo primeiro (ou limpe o campo) e tente de novo."
        });
        return;
      }
    }

    const lines: string[] = [];
    if (!existing) lines.push(REQUIRED_SPREADSHEET_COLUMNS.join("\t"));
    lines.push(buildLine({
      tipo: "Produto Principal",
      sku: parent.sku,
      nome: parent.nome,
      ncm: parent.ncm,
      preco: parent.preco,
      estoque: parent.estoque,
      pesoLiquido: parent.pesoLiquido,
      pesoBruto: parent.pesoBruto,
      gtin: parent.gtin,
      largura: parent.largura,
      altura: parent.altura,
      profundidade: parent.profundidade,
      marca: parent.marca,
      infos: parent.infos,
      link: parent.link
    }));
    for (const row of validRows) {
      const nome = attrKeys
        .map((key) => ({ key, value: String(row.values[key] ?? "").trim() }))
        .filter((item) => item.value)
        .map((item) => `${item.key}:${item.value}`)
        .join(";");
      lines.push(buildLine({
        tipo: "Variação",
        sku: row.sku,
        nome,
        ncm: parent.ncm,
        preco: row.preco,
        estoque: row.estoque,
        pesoLiquido: parent.pesoLiquido,
        pesoBruto: parent.pesoBruto,
        gtin: row.gtin,
        largura: parent.largura,
        altura: parent.altura,
        profundidade: parent.profundidade,
        marca: parent.marca,
        infos: "",
        link: ""
      }));
    }

    onAppend((existing ? "\n" : "") + lines.join("\n"));
    setMessage({ type: "success", text: `Adicionado: 1 pai + ${validRows.length} variacoes na planilha abaixo.` });
    setParent((prev) => ({ ...prev, sku: "", nome: "", gtin: "", infos: "" }));
    setRows([emptyRowLocal()]);
    setGradeValues({});
  }

  if (!open) {
    return (
      <Card className="p-4">
        <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(true)}>
          <Layers size={18} className="text-slate-600" />
          <span className="text-sm font-semibold">Montar produto com variacoes</span>
          <span className="text-xs text-slate-500">— preencha o pai e as variacoes em formulario; o app escreve as linhas da planilha para voce</span>
        </button>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <Layers size={18} />
        <h2 className="mr-auto text-base font-semibold">Montar produto com variacoes</h2>
        <Button variant="ghost" onClick={() => setOpen(false)}>Fechar</Button>
      </div>

      <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Produto principal (o anuncio)</p>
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
        placeholder="Principais informacoes do produto (medidas, material, texto comercial)..."
      />

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase text-slate-500">Atributos da variacao:</p>
        {attrKeys.map((key) => (
          <span key={key} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {key}
            {attrKeys.length > 1 && (
              <button type="button" onClick={() => removeKey(key)} aria-label={`Remover ${key}`}>
                <Trash2 size={11} />
              </button>
            )}
          </span>
        ))}
        <Input className="h-8 w-32 text-xs" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="Ex.: Tamanho" />
        <Button variant="ghost" className="h-8 px-2 text-xs" onClick={addKey}><Plus size={13} /> Atributo</Button>
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-md border border-slate-200 bg-slate-50 p-3">
        <p className="w-full text-xs text-slate-500">Gerar grade (opcional): liste os valores separados por virgula e gere as combinacoes — depois ajuste os SKUs.</p>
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

      <div className="overflow-auto rounded-md border border-slate-200">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-slate-100 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-2 py-2">SKU da variacao *</th>
              {attrKeys.map((key) => <th key={key} className="px-2 py-2">{key}</th>)}
              <th className="px-2 py-2">Estoque</th>
              <th className="px-2 py-2">Preço (vazio = herda)</th>
              <th className="px-2 py-2">GTIN</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="px-2 py-1.5"><Input className="h-8 text-xs" value={row.sku} onChange={(e) => setRowValue(index, { sku: e.target.value })} placeholder="SKU do cliente" /></td>
                {attrKeys.map((key) => (
                  <td key={key} className="px-2 py-1.5">
                    <Input className="h-8 text-xs" value={row.values[key] ?? ""} onChange={(e) => setRowAttr(index, key, e.target.value)} placeholder={key} />
                  </td>
                ))}
                <td className="px-2 py-1.5"><Input className="h-8 w-20 text-xs" value={row.estoque} onChange={(e) => setRowValue(index, { estoque: e.target.value })} /></td>
                <td className="px-2 py-1.5"><Input className="h-8 w-24 text-xs" value={row.preco} onChange={(e) => setRowValue(index, { preco: e.target.value })} /></td>
                <td className="px-2 py-1.5"><Input className="h-8 w-32 text-xs" value={row.gtin} onChange={(e) => setRowValue(index, { gtin: e.target.value })} /></td>
                <td className="px-2 py-1.5 text-right">
                  <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))} aria-label="Remover linha">
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => setRows((prev) => [...prev, emptyRowLocal()])}><Plus size={14} /> Adicionar variacao</Button>
        <Button onClick={appendToSheet}><Layers size={15} /> Adicionar a planilha</Button>
        {message && (
          <span className={message.type === "error" ? "text-sm font-medium text-red-700" : "text-sm font-medium text-emerald-700"}>{message.text}</span>
        )}
      </div>
    </Card>
  );
}

function emptyRow(keys: string[]): VariationRow {
  return { sku: "", values: Object.fromEntries(keys.map((key) => [key, ""])), estoque: "", preco: "", gtin: "" };
}

function skuPart(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toUpperCase();
}

// Monta a linha TSV na ordem das colunas obrigatorias do app.
function buildLine(fields: {
  tipo: string; sku: string; nome: string; ncm: string; preco: string; estoque: string;
  pesoLiquido: string; pesoBruto: string; gtin: string; largura: string; altura: string;
  profundidade: string; marca: string; infos: string; link: string;
}) {
  const byColumn: Record<string, string> = {
    "Tipo de Produto": fields.tipo,
    "Código SKU": fields.sku,
    "Nome do Produto": fields.nome,
    "NCM": fields.ncm,
    "Unidade": "Unidade",
    "Preço": fields.preco,
    "Estoque": fields.estoque,
    "Peso líquido (Kg)": fields.pesoLiquido,
    "Peso bruto (Kg)": fields.pesoBruto,
    "GTIN/EAN (Código de Barras)": fields.gtin,
    "Largura do Produto Embalado(cm)": fields.largura,
    "Altura do Produto Embalado(cm)": fields.altura,
    "Profundidade do produto Embalado(cm)": fields.profundidade,
    "Marca do produto": fields.marca,
    "Principais informações do produto": fields.infos,
    "LinkAnuncio": fields.link
  };
  return REQUIRED_SPREADSHEET_COLUMNS.map((column) => cleanCell(byColumn[column] ?? "")).join("\t");
}

function cleanCell(value: string) {
  return String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
}
