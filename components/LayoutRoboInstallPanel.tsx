"use client";

import React, { useState } from "react";
import { AlertTriangle, Bot, Check, Copy, ExternalLink, Video } from "lucide-react";
import { Card } from "@/components/ui";

// Copiados literalmente do COMECE-AQUI.md do repo robo-de-fotos-truthcommerce - nao parafrasear se o guia mudar.
const MAC_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.command -o ~/Desktop/nova-loja.command && chmod +x ~/Desktop/nova-loja.command';

const WINDOWS_COMMAND =
  'curl.exe -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.bat -o "$([Environment]::GetFolderPath(\'Desktop\'))\\nova-loja.bat"';

const GUIA_COMPLETO_URL =
  "https://github.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/blob/main/COMECE-AQUI.md";

export function LayoutRoboInstallPanel() {
  const [copied, setCopied] = useState<"mac" | "windows" | null>(null);

  async function copy(text: string, which: "mac" | "windows") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <Card className="max-w-2xl p-5">
      <div className="mb-1 flex items-center gap-2">
        <Bot size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold">O que é</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Um agente de IA que ajusta o layout (CSS/JS/HTML) de temas Nuvemshop das lojas dos
        clientes, sem precisar saber programar. Ele sempre mostra o preview da mudança ao vivo
        e só publica na loja depois que você aprovar.
      </p>

      <div
        className="mb-5 flex items-start gap-2 rounded-card border p-3"
        style={{
          borderColor: "var(--warn)",
          background: "color-mix(in srgb, var(--warn) 15%, transparent)"
        }}
      >
        <AlertTriangle size={16} className="mt-0.5 shrink-0" style={{ color: "var(--warn)" }} />
        <p className="text-sm" style={{ color: "var(--ink)" }}>
          Ao abrir o <code>nova-loja</code> (duplo clique) pela primeira vez, ele pergunta qual
          agente usar — escolha sempre <b>Codex</b> (aperte Enter). Não escolha Claude para essa
          ferramenta.
        </p>
      </div>

      <ol className="space-y-4 text-sm" style={{ color: "var(--ink)" }}>
        <li>
          <p className="font-medium">1. Instale o Node</p>
          <p style={{ color: "var(--muted)" }}>
            Abra{" "}
            <a
              href="https://nodejs.org"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 font-medium hover:underline"
              style={{ color: "var(--info)" }}
            >
              nodejs.org <ExternalLink size={12} />
            </a>{" "}
            e instale a versão sugerida pelo site (avançar, avançar, concluir).
          </p>
        </li>
        <li>
          <p className="font-medium">2. Instale e logue no Codex</p>
          <p style={{ color: "var(--muted)" }}>
            Siga as instruções em{" "}
            <a
              href="https://developers.openai.com/codex"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 font-medium hover:underline"
              style={{ color: "var(--info)" }}
            >
              developers.openai.com/codex <ExternalLink size={12} />
            </a>
            . Precisa de uma conta ChatGPT/Codex — peça acesso ao time se não tiver.
          </p>
        </li>
        <li>
          <p className="font-medium">3. Copie e cole o comando de instalação</p>
          <p className="mb-2" style={{ color: "var(--muted)" }}>
            Abra o Terminal (Mac: <code>Cmd + Espaço</code>, digite <code>Terminal</code>;
            Windows: tecla Windows, digite <code>powershell</code>), cole o comando do seu
            sistema e aperte Enter. Vai aparecer um arquivo <code>nova-loja</code> na área de
            trabalho.
          </p>
          <div className="space-y-3">
            <CommandBlock
              label="Mac"
              command={MAC_COMMAND}
              copied={copied === "mac"}
              onCopy={() => copy(MAC_COMMAND, "mac")}
            />
            <CommandBlock
              label="Windows (PowerShell)"
              command={WINDOWS_COMMAND}
              copied={copied === "windows"}
              onCopy={() => copy(WINDOWS_COMMAND, "windows")}
            />
            <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
              Copie exatamente como está, incluindo o <code>.exe</code> — sem ele o PowerShell
              reclama de &quot;parâmetro fsSL&quot;.
            </p>
          </div>
        </li>
      </ol>

      <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
        Depois de instalado, dê dois cliques no <code>nova-loja</code> sempre que for ajustar o
        layout de uma loja. Veja o passo a passo completo (uso do dia a dia, problemas comuns)
        em{" "}
        <a
          href={GUIA_COMPLETO_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1 font-medium hover:underline"
          style={{ color: "var(--info)" }}
        >
          COMECE-AQUI.md <ExternalLink size={12} />
        </a>
        .
      </p>

      <div
        className="mt-5 flex aspect-video items-center justify-center rounded-card border border-dashed"
        style={{ borderColor: "var(--line)", color: "var(--muted)" }}
      >
        <div className="flex flex-col items-center gap-2 text-sm">
          <Video size={20} />
          Vídeo de uso em breve
        </div>
      </div>
    </Card>
  );
}

function CommandBlock({
  label, command, copied, onCopy
}: { label: string; command: string; copied: boolean; onCopy: () => void }) {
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
