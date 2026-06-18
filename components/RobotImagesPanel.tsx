"use client";

import { useState } from "react";
import { Bot, Check, Copy } from "lucide-react";
import { Button, Card } from "@/components/ui";

export function RobotImagesPanel() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ projectName: string; watchCmd: string; testCmd: string } | null>(null);
  const [copied, setCopied] = useState<"watch" | "test" | null>(null);

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/images/robot-token");
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao gerar token.");
      const baseUrl = body.baseUrl || window.location.origin;
      const base = `node scripts/codex-image-robot.mjs --base-url ${baseUrl} --token ${body.token}`;
      setData({
        projectName: body.projectName,
        watchCmd: `${base} --watch`,
        testCmd: `${base} --limit 1 --dry`
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao gerar token.");
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string, which: "watch" | "test") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <Card className="mb-6 p-5">
      <div className="mb-1 flex items-center gap-2">
        <Bot size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Robo de imagens (Codex)</h2>
      </div>
      <p className="mb-3 text-sm text-slate-600">
        Gera o comando pronto pra rodar o robo no seu PC. Ele pega os produtos confirmados deste projeto e gera as 4 imagens.
        Pre-requisitos no PC: <code className="rounded bg-slate-100 px-1">git pull</code> no repo e <b>Codex CLI logado</b>.
      </p>
      <Button onClick={generate} disabled={loading}>
        <Bot size={16} /> {loading ? "Gerando..." : "Gerar comando do robo (este projeto)"}
      </Button>
      {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}

      {data && (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-slate-600">
            Token gerado para o projeto <b>{data.projectName}</b> (vale 30 dias). Cole no terminal, dentro da pasta do projeto:
          </p>

          <CommandBlock
            label="Modo vigia (deixa rodando e pega sozinho o que for confirmado)"
            command={data.watchCmd}
            copied={copied === "watch"}
            onCopy={() => copy(data.watchCmd, "watch")}
          />
          <CommandBlock
            label="Teste rapido (so mostra a fila, nao gera nada)"
            command={data.testCmd}
            copied={copied === "test"}
            onCopy={() => copy(data.testCmd, "test")}
          />
        </div>
      )}
    </Card>
  );
}

function CommandBlock({ label, command, copied, onCopy }: { label: string; command: string; copied: boolean; onCopy: () => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <button onClick={onCopy} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
          {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-md bg-slate-900 px-3 py-2 text-xs text-slate-100">
        <code>{command}</code>
      </pre>
    </div>
  );
}
