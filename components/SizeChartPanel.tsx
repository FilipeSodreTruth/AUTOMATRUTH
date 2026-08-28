"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Ruler, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Panel } from "@/components/hud";
import { Button, Input, Textarea } from "@/components/ui";
import type { SizeChart } from "@/lib/size-chart";

// Painel da tabela de medidas (conjunto roupa, slot "tabela-medidas"). O operador
// digita os CENTIMETROS - o servidor desenha a imagem por codigo (satori), sem IA
// e sem custo, com o numero exato do que foi digitado (ver app/api/products/[id]/
// size-chart/route.ts). As celulas SEMPRE saem como string (nunca number): sao
// inputs de texto, e o JSON.stringify no PUT nao converte nada.
export function SizeChartPanel({
  productId,
  isVariation,
  initialChart,
  initialSkeleton
}: {
  productId: string;
  // Produto que e VARIACAO nao tem variacoes proprias -> esqueleto sempre vazio.
  // A tabela pertence ao produto PAI (um so, valendo para todos os tamanhos dele).
  isVariation: boolean;
  initialChart: SizeChart | null;
  initialSkeleton: SizeChart;
}) {
  if (isVariation) {
    return (
      <Panel variant="flat" className="p-5">
        <div className="mb-2 flex items-center gap-2">
          <Ruler size={18} style={{ color: "var(--info)" }} />
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Tabela de medidas</h2>
        </div>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Este produto é uma variação. A tabela de medidas é preenchida uma única vez no produto <strong>pai</strong> e
          vale para todos os tamanhos dele — abra o produto pai para editá-la.
        </p>
      </Panel>
    );
  }
  return <SizeChartEditor productId={productId} initialChart={initialChart} initialSkeleton={initialSkeleton} />;
}

function SizeChartEditor({
  productId, initialChart, initialSkeleton
}: {
  productId: string;
  initialChart: SizeChart | null;
  initialSkeleton: SizeChart;
}) {
  const router = useRouter();
  const base = initialChart ?? initialSkeleton;
  const [columns, setColumns] = useState<string[]>(base.columns);
  const [rows, setRows] = useState<Array<{ size: string; values: string[] }>>(base.rows);
  const [hasSaved, setHasSaved] = useState(Boolean(initialChart));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function updateColumnLabel(index: number, value: string) {
    setColumns((prev) => prev.map((c, i) => (i === index ? value : c)));
  }
  function addColumn() {
    setColumns((prev) => [...prev, ""]);
    setRows((prev) => prev.map((r) => ({ ...r, values: [...r.values, ""] })));
  }
  function removeColumn(index: number) {
    setColumns((prev) => prev.filter((_, i) => i !== index));
    setRows((prev) => prev.map((r) => ({ ...r, values: r.values.filter((_, i) => i !== index) })));
  }
  function updateRowSize(index: number, value: string) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, size: value } : r)));
  }
  function updateCell(rowIndex: number, colIndex: number, value: string) {
    setRows((prev) =>
      prev.map((r, i) => (i === rowIndex ? { ...r, values: r.values.map((v, j) => (j === colIndex ? value : v)) } : r))
    );
  }
  function addRow() {
    setRows((prev) => [...prev, { size: "", values: columns.map(() => "") }]);
  }
  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  async function save(body: { chart: SizeChart } | { paste: string }) {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/products/${productId}/size-chart`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar a tabela de medidas.");
      setColumns(data.chart.columns);
      setRows(data.chart.rows);
      setHasSaved(true);
      setPasting(false);
      setPasteText("");
      setSuccess("Tabela gerada — a imagem aparece na galeria de imagens, aguardando revisão.");
      // A galeria de imagens e outro componente, com a lista vinda do server.
      // Sem este refresh a imagem so aparecia depois de um F5 - e a mensagem
      // acima ficava mentindo pro operador.
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao gerar a tabela de medidas.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setConfirmRemove(false);
    setRemoving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/products/${productId}/size-chart`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao remover a tabela de medidas.");
      setHasSaved(false);
      setSuccess("Tabela removida.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover a tabela de medidas.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Ruler size={18} style={{ color: "var(--info)" }} />
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Tabela de medidas</h2>
        <button
          type="button"
          onClick={() => setPasting((p) => !p)}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          Colar do Excel
        </button>
      </div>

      <p className="mb-3 text-xs" style={{ color: "var(--muted)" }}>
        Digite os centímetros de cada tamanho — o sistema desenha a imagem na hora, sem IA, com os números exatos que
        você digitar aqui.
      </p>

      {rows.length === 0 && (
        <p className="mb-3 text-xs" style={{ color: "var(--warn)" }}>
          Não encontramos tamanhos nas variações deste produto para preencher a tabela sozinho — adicione as linhas na
          mão com o botão &quot;Adicionar tamanho&quot; abaixo.
        </p>
      )}

      {pasting && (
        <div className="mb-4 rounded-card border p-3" style={{ borderColor: "var(--line)" }}>
          <Textarea
            value={pasteText}
            onChange={(event) => setPasteText(event.target.value)}
            rows={5}
            placeholder={"Cole aqui direto do Excel — cabeçalho na primeira linha, primeira coluna = tamanho:\nTamanho\tLargura\tComprimento\n4\t38\t58\n6\t40\t60"}
            className="text-xs"
          />
          <div className="mt-2 flex items-center gap-2">
            <Button
              variant="secondary"
              className="h-8 px-3 text-xs"
              disabled={saving || !pasteText.trim()}
              onClick={() => void save({ paste: pasteText })}
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : null} Usar o texto colado
            </Button>
            <button
              type="button"
              onClick={() => { setPasting(false); setPasteText(""); }}
              className="text-xs font-medium hover:opacity-80"
              style={{ color: "var(--muted)" }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="border-b p-1.5 text-left text-xs font-semibold" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                Tamanho
              </th>
              {columns.map((col, colIndex) => (
                <th key={colIndex} className="border-b p-1.5 text-left" style={{ borderColor: "var(--line)" }}>
                  <div className="flex items-center gap-1">
                    <Input
                      value={col}
                      onChange={(event) => updateColumnLabel(colIndex, event.target.value)}
                      placeholder="Ex.: Largura"
                      className="h-8 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeColumn(colIndex)}
                      disabled={columns.length <= 1}
                      className="shrink-0 rounded-full p-1 hover:opacity-80 disabled:opacity-30"
                      style={{ color: "var(--danger)" }}
                      title="Remover coluna"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </th>
              ))}
              <th className="border-b p-1.5" style={{ borderColor: "var(--line)" }}>
                <button
                  type="button"
                  onClick={addColumn}
                  className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium hover:opacity-80"
                  style={{ color: "var(--info)" }}
                >
                  <Plus size={13} /> Coluna
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <td className="border-b p-1.5" style={{ borderColor: "var(--line)" }}>
                  <Input
                    value={row.size}
                    onChange={(event) => updateRowSize(rowIndex, event.target.value)}
                    placeholder="Ex.: P"
                    className="h-8 w-20 text-xs"
                  />
                </td>
                {row.values.map((value, colIndex) => (
                  <td key={colIndex} className="border-b p-1.5" style={{ borderColor: "var(--line)" }}>
                    <Input
                      value={value}
                      onChange={(event) => updateCell(rowIndex, colIndex, event.target.value)}
                      placeholder="cm"
                      className="h-8 text-xs"
                    />
                  </td>
                ))}
                <td className="border-b p-1.5 text-center" style={{ borderColor: "var(--line)" }}>
                  <button
                    type="button"
                    onClick={() => removeRow(rowIndex)}
                    className="rounded-full p-1 hover:opacity-80"
                    style={{ color: "var(--danger)" }}
                    title="Remover linha"
                  >
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={addRow}
        className="mt-2 inline-flex items-center gap-1 text-xs font-medium hover:opacity-80"
        style={{ color: "var(--info)" }}
      >
        <Plus size={13} /> Adicionar tamanho
      </button>

      {error && <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
      {success && <p className="mt-3 text-sm" style={{ color: "var(--ok)" }}>{success}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={saving} onClick={() => void save({ chart: { columns, rows } })}>
          {saving ? <Loader2 size={15} className="animate-spin" /> : null} Gerar tabela
        </Button>
        {hasSaved && (
          <Button variant="secondary" disabled={removing} onClick={() => setConfirmRemove(true)}>
            {removing ? <Loader2 size={15} className="animate-spin" /> : null} Remover tabela
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title="Remover tabela de medidas"
        tone="danger"
        description="Remove a tabela e a imagem gerada. Você pode preencher os números e gerar de novo quando quiser."
        confirmLabel="Remover"
        busy={removing}
        onConfirm={remove}
        onCancel={() => setConfirmRemove(false)}
      />
    </Panel>
  );
}
