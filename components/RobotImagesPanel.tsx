"use client";

import { useState } from "react";
import { Bot, Check, Copy, Download, ChevronDown } from "lucide-react";
import { Button, Card } from "@/components/ui";

export function RobotImagesPanel({ isAdmin, lastPhotoAt, generatingCount }: { isAdmin: boolean; lastPhotoAt: string | null; generatingCount: number }) {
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
        throw new Error(body.error || "Falha ao gerar o robô.");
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
      setError(err instanceof Error ? err.message : "Falha ao baixar o robô.");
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
        <h2 className="text-base font-semibold">Robô de fotos</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        {generatingCount > 0
          ? `O robô tem ${generatingCount} foto${generatingCount === 1 ? "" : "s"} na fila para gerar.`
          : lastPhotoAt
            ? `Última foto recebida em ${new Date(lastPhotoAt).toLocaleString("pt-BR")}.`
            : "O robô ainda não gerou nenhuma foto neste projeto."}
      </p>

      <aside className="mb-4 rounded-card border-2 p-4" style={{ borderColor: "var(--info)" }}>
        <h3 className="text-xl font-bold">O robô atualiza sempre que você abre</h3>
        <p>Baixe e extraia esta versão uma vez por projeto. Nas próximas atualizações, basta fechar e abrir o robô pelo mesmo atalho. Não precisa baixar outro ZIP.</p>
      </aside>
      <Button onClick={downloadRobot} disabled={downloading}>
        <Download size={16} /> {downloading ? "Gerando..." : "Baixar robô de fotos (este projeto)"}
      </Button>

      <ol className="mt-3 list-decimal space-y-1 rounded-card border p-3 pl-8 text-sm" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--ink)" }}>
        <li>Baixe o robô no botão acima e <b>extraia</b> o .zip.</li>
        <li>Dê <b>dois cliques em &quot;iniciar.cmd&quot;</b> (Mac: &quot;iniciar.command&quot;).</li>
        <li>Deixe a janela aberta — as fotos aparecem sozinhas aqui no sistema.</li>
      </ol>
      <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
        Primeira vez? Veja o passo a passo completo em <a className="font-medium hover:underline" style={{ color: "var(--info)" }} href="/ajuda#robo">Como funciona</a>.
      </p>

      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}

      {/* Modo avancado: linha de comando, so para admins. */}
      {isAdmin && (
        <>
          <button
            onClick={() => setAdvancedOpen((v) => !v)}
            className="mt-4 inline-flex items-center gap-1 text-xs font-medium transition hover:opacity-80"
            style={{ color: "var(--muted)" }}
          >
            <ChevronDown size={14} className={advancedOpen ? "rotate-180 transition" : "transition"} />
            Modo avançado (linha de comando)
          </button>

          {advancedOpen && (
            <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
              <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>
                Pra quem já tem o repo clonado: gere o token e rode o comando na pasta do projeto.
              </p>
              <Button onClick={generateCmd} disabled={loadingCmd}>
                <Bot size={16} /> {loadingCmd ? "Gerando..." : "Gerar comando (este projeto)"}
              </Button>

              {data && (
                <div className="mt-3 space-y-3">
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    Projeto <b>{data.projectName}</b>. Gera só as fotográficas 1/4 em modo vigia:
                  </p>
                  <CommandBlock
                    label="Comando (modo vigia, só 1 e 4)"
                    command={data.watchCmd}
                    copied={copied === "watch"}
                    onCopy={() => copy(data.watchCmd, "watch")}
                  />
                  <CommandBlock
                    label="Só o token (pra colar no iniciar.cmd)"
                    command={data.token}
                    copied={copied === "token"}
                    onCopy={() => copy(data.token, "token")}
                  />
                </div>
              )}
            </div>
          )}
        </>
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
          className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-control px-3 py-2 text-xs" style={{ background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--line)" }}>
        <code>{command}</code>
      </pre>
    </div>
  );
}
