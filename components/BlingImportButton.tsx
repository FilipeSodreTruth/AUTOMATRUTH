"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { Button, Textarea } from "@/components/ui";

interface Status {
  connected: boolean;
}

interface ImportBreakdown {
  created: number;
  updated: number;
}

interface ImportResponse {
  ok?: boolean;
  error?: string;
  created?: number;
  updated?: number;
  skipped?: number;
  imagesImported?: number;
  errors?: unknown[];
  products?: ImportBreakdown;
  variations?: ImportBreakdown;
  notImported?: number;
  limitMessage?: string;
  notFoundCodes?: string[];
}

function parseCodesInput(value: string): string[] {
  return value
    .split(/[\r\n,;\t]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

// Lista truncada pra nao estourar a mensagem quando muitos codigos nao batem
// (ex.: quase todos os 259 colados por engano com delimitador errado).
const NOT_FOUND_PREVIEW_LIMIT = 10;
function formatNotFoundList(codes: string[]): string {
  if (codes.length <= NOT_FOUND_PREVIEW_LIMIT) return codes.join(", ");
  const preview = codes.slice(0, NOT_FOUND_PREVIEW_LIMIT).join(", ");
  return `${preview} e mais ${codes.length - NOT_FOUND_PREVIEW_LIMIT}`;
}

// Puxa os produtos da conta Bling conectada pra dentro do projeto: cria os
// novos e ATUALIZA os existentes por blingProductId/SKU, inclusive o custo
// (alimenta a aba de Precificacao). Uma unica chamada importa tudo - o
// servidor pagina e faz upsert produto a produto (ver app/api/import/bling).
// Campo de codigos opcional: quando preenchido, so os produtos pai/simples
// que baterem sao processados (variacoes entram junto automaticamente).
export function BlingImportButton() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [codesInput, setCodesInput] = useState("");
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function refresh() {
    try {
      const res = await fetch("/api/import/bling");
      const data = await res.json();
      if (res.ok && data.ok) setStatus({ connected: Boolean(data.connected) });
    } catch {
      setStatus({ connected: false });
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function run() {
    if (!status?.connected) return;
    const codes = parseCodesInput(codesInput);
    const confirmMessage = codes.length
      ? `Importar só os ${codes.length} código(s)/SKU(s) informado(s)? Cria os novos e ATUALIZA os que já existem (por SKU/vínculo Bling), inclusive o custo.`
      : "Importar produtos do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo.";
    const ok = window.confirm(confirmMessage);
    if (!ok) return;

    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/import/bling", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(codes.length ? { codes } : {})
      });
      const data = (await res.json().catch(() => ({}))) as ImportResponse;
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      const errorNote = data.errors?.length ? ` · ${data.errors.length} com erro` : "";
      const productNote = data.products
        ? `produtos: ${data.products.created} criado(s), ${data.products.updated} atualizado(s)`
        : `${data.created} criado(s), ${data.updated} atualizado(s)`;
      const variationNote =
        data.variations && (data.variations.created || data.variations.updated)
          ? `; variacoes: ${data.variations.created} criada(s), ${data.variations.updated} atualizada(s)`
          : "";
      const imagesNote = data.imagesImported ? `; ${data.imagesImported} com foto do Bling` : "";
      const limitNote = data.limitMessage ? ` ${data.limitMessage}` : "";
      const notFoundNote = data.notFoundCodes?.length
        ? `; ${data.notFoundCodes.length} código(s) não encontrado(s) (confira se são de produto pai, não de variação, e se o produto está ativo no Bling): ${formatNotFoundList(data.notFoundCodes)}`
        : "";
      setMessage({
        type: "ok",
        text: `Importado ✔ — ${productNote}${variationNote}${imagesNote}${data.skipped ? `, ${data.skipped} pulado(s)` : ""}${errorNote}.${limitNote}${notFoundNote}`
      });
      router.refresh();
      await refresh();
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Falha ao importar." });
    } finally {
      setRunning(false);
    }
  }

  if (!status?.connected) return null;

  return (
    <div className="flex flex-col items-start gap-2">
      <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
        Importar só estes códigos/SKUs (um por linha ou separados por vírgula, opcional)
        <Textarea
          className="mt-1 min-h-20 w-full max-w-md"
          value={codesInput}
          onChange={(event) => setCodesInput(event.target.value)}
          placeholder={"KIT1BR1PRPSGA\nOUTRO-CODIGO, MAIS-UM"}
          disabled={running}
        />
      </label>
      <Button type="button" variant="ghost" onClick={run} disabled={running}>
        {running ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        Importar do Bling
      </Button>
      <p className="text-xs" style={{ color: "var(--muted)" }}>Cria/atualiza produtos por SKU, inclusive o custo (alimenta a Precificação). Campo de códigos vazio importa a conta inteira. Cole o código do produto pai — as variações entram junto automaticamente; o código de uma variação, sozinho, não é encontrado. Produtos inativos no Bling também não são encontrados.</p>
      {message && (
        <p className="text-xs font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
      )}
    </div>
  );
}
