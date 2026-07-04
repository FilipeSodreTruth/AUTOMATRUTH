"use client";

import { useState } from "react";
import { Bot, Check, Copy, Download, ChevronDown } from "lucide-react";
import { Button, Card } from "@/components/ui";

export function RobotImagesPanel() {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Modo avancado (linha de comando)
  const [loadingCmd, setLoadingCmd] = useState(false);
  const [data, setData] = useState<{ projectName: string; token: string; watchCmd: string } | null>(null);
  const [copied, setCopied] = useState<"token" | "watch" | null>(null);

  // Camada 2: baixa o .zip pronto (scripts + iniciar.cmd com URL/token embutidos).
  async function downloadRobot() {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch("/api/images/robot-launcher");
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Falha ao gerar o robo.");
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const name = cd.match(/filename="?([^"]+)"?/)?.[1] || "robo-fotos.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao baixar o robo.");
    } finally {
      setDownloading(false);
    }
  }

  async function generateCmd() {
    setLoadingCmd(true);
    setError(null);
    try {
      const response = await fetch("/api/images/robot-token");
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao gerar token.");
      const baseUrl = body.baseUrl || window.location.origin;
      setData({
        projectName: body.projectName,
        token: body.token,
        watchCmd: `node scripts/codex-image-robot.mjs --base-url ${baseUrl} --token ${body.token} --roles photographic --watch`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao gerar token.");
    } finally {
      setLoadingCmd(false);
    }
  }

  async function copy(text: string, which: "token" | "watch") {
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
        <Bot size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold">Robo de imagens (fotos 1 e 4, sem custo)</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Os cards <b>2 e 3</b> (texto) saem sozinhos no servidor. As fotos <b>1 (fundo branco)</b> e{" "}
        <b>4 (ambientada)</b> sao geradas <b>no seu PC</b> pelo Codex, <b>sem custo</b>. Baixe o robo,
        de dois cliques e pronto.
      </p>

      <Button onClick={downloadRobot} disabled={downloading}>
        <Download size={16} /> {downloading ? "Gerando..." : "Baixar robo de fotos (este projeto)"}
      </Button>

      <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm text-slate-600">
        <p className="font-medium text-slate-700">Como usar (so na 1a vez precisa instalar):</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li>
            Instale o <b>Node.js</b> (nodejs.org) e o <b>Codex</b> logado (<code className="rounded bg-slate-200 px-1">codex login</code>).
          </li>
          <li>Baixe o robo aqui, <b>extraia</b> o .zip.</li>
          <li>
            De <b>dois cliques em "iniciar.cmd"</b>. Ele fica gerando as fotos. Pode minimizar.
          </li>
        </ol>
        <p className="mt-1 text-xs text-slate-500">O token dentro do robo vale ~90 dias. Depois, e so baixar de novo.</p>
      </div>

      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}

      {/* Modo avancado: linha de comando, pra quem ja tem o repo clonado. */}
      <button
        onClick={() => setAdvancedOpen((v) => !v)}
        className="mt-4 inline-flex items-center gap-1 text-xs font-medium transition hover:opacity-80"
        style={{ color: "var(--muted)" }}
      >
        <ChevronDown size={14} className={advancedOpen ? "rotate-180 transition" : "transition"} />
        Modo avancado (linha de comando)
      </button>

      {advancedOpen && (
        <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
          <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>
            Pra quem ja tem o repo clonado: gere o token e rode o comando na pasta do projeto.
          </p>
          <Button onClick={generateCmd} disabled={loadingCmd}>
            <Bot size={16} /> {loadingCmd ? "Gerando..." : "Gerar comando (este projeto)"}
          </Button>

          {data && (
            <div className="mt-3 space-y-3">
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Projeto <b>{data.projectName}</b>. Gera so as fotograficas 1/4 em modo vigia:
              </p>
              <CommandBlock
                label="Comando (modo vigia, so 1 e 4)"
                command={data.watchCmd}
                copied={copied === "watch"}
                onCopy={() => copy(data.watchCmd, "watch")}
              />
              <CommandBlock
                label="So o token (pra colar no iniciar.cmd)"
                command={data.token}
                copied={copied === "token"}
                onCopy={() => copy(data.token, "token")}
              />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function CommandBlock({ label, command, copied, onCopy }: { label: string; command: string; copied: boolean; onCopy: () => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>{label}</span>
        <button
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-md bg-slate-900 px-3 py-2 text-xs text-slate-100">
        <code>{command}</code>
      </pre>
    </div>
  );
}
