"use client";

// Varredura de mercado: sobe a planilha (nome + custo) e entrega o comando do
// robô que faz a coleta.
//
// A coleta NAO acontece aqui. O Mercado Livre redireciona pra verificacao de
// conta qualquer requisicao que nao pareca navegacao de navegador - servidor,
// extensao e fetch levam 302 igual. So navegador de verdade passa, entao quem
// coleta e um robô local (scripts/market-scan-robot.mjs, Playwright sobre o
// Chrome do operador), no mesmo molde do robô de imagens que ele ja roda.

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { Kicker, Panel } from "@/components/hud";

export type MarketScanView = {
  id: string;
  name: string;
  createdAt: string;
  total: number;
  pendentes: number;
  comConcorrentes: number;
};

const COMANDO_LOGIN = "npm run market-scan -- --login";
const PASTA_DO_PROJETO = "Documents/API-MercadoLivre";

// Bloco de um passo: numero, o que faz, o comando e o botao de copiar. O operador
// nao deve precisar montar linha de comando na mao.
function Passo({
  numero, titulo, comando, copiado, aoCopiar, children
}: {
  numero: number;
  titulo: string;
  comando: string;
  copiado: string | null;
  aoCopiar: (valor: string | null) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4">
      <p className="text-xs font-semibold" style={{ color: "var(--ink)" }}>{numero}. {titulo}</p>
      <div className="mt-1 flex items-start gap-2">
        <code
          className="block flex-1 overflow-x-auto whitespace-pre rounded-control p-2 text-[11px]"
          style={{ background: "var(--panel-inset)", color: "var(--ink)" }}
        >
          {comando}
        </code>
        <button
          type="button"
          className="focus-ring shrink-0 rounded-control border px-2 py-1 text-[11px]"
          style={{ borderColor: "var(--line)", color: copiado === comando ? "var(--ok)" : "var(--muted)" }}
          onClick={() => {
            void navigator.clipboard.writeText(comando).then(() => aoCopiar(comando));
          }}
        >
          {copiado === comando ? "copiado" : "copiar"}
        </button>
      </div>
      <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>{children}</p>
    </div>
  );
}

// Importar e apagar rodada seguem admin-only (as rotas tambem recusam) - o
// operador ve a rodada e o veredito, mas nao cria nem destroi lote.
export function MarketScanPanel({ scans, isAdmin }: { scans: MarketScanView[]; isAdmin: boolean }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [apagando, setApagando] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [comando, setComando] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);

  async function criar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setEnviando(true);
    setErro(null);
    setMensagem(null);
    try {
      const resposta = await fetch("/api/opportunities/scan", { method: "POST", body: form });
      const body = await resposta.json().catch(() => ({}));
      if (!resposta.ok || !body.ok) throw new Error(body.error || "Falha ao criar a varredura.");
      const ignorados = Array.isArray(body.ignorados) ? body.ignorados.length : 0;
      setMensagem(
        `${body.importados} produto(s) importado(s)` +
        (ignorados ? ` · ${ignorados} linha(s) fora: sem nome ou sem custo.` : ".")
      );
      router.refresh();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha ao criar a varredura.");
    } finally {
      setEnviando(false);
    }
  }

  // Token do robô: o MESMO de /api/images/robot-token. Um token so pros dois robôs.
  async function prepararComando(scan: MarketScanView) {
    setErro(null);
    try {
      const resposta = await fetch("/api/images/robot-token");
      const body = await resposta.json().catch(() => ({}));
      if (!resposta.ok || !body.ok) throw new Error(body.error || "Falha ao gerar o token do robô.");
      // O endereco que o operador esta USANDO, nao o APP_BASE_URL do .env: em dev
      // as duas coisas divergem (a variavel dizia 3001 com o servidor na 3000) e o
      // robô ficaria batendo na porta errada. Em producao sao o mesmo valor.
      const base = window.location.origin;
      setComando(`npm run market-scan -- --base-url ${base} --token ${body.token} --batch ${scan.id}`);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha ao gerar o token do robô.");
    }
  }

  async function apagar(scan: MarketScanView) {
    if (!window.confirm(`Apagar a rodada "${scan.name}" e os ${scan.total} produto(s) dela?`)) return;
    setApagando(scan.id);
    setErro(null);
    try {
      const resposta = await fetch(`/api/opportunities/scan/${scan.id}`, { method: "DELETE" });
      const body = await resposta.json().catch(() => ({}));
      if (!resposta.ok || !body.ok) throw new Error(body.error || "Falha ao apagar a varredura.");
      setMensagem(`Rodada "${scan.name}" apagada.`);
      setComando(null);
      router.refresh();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha ao apagar a varredura.");
    } finally {
      setApagando(null);
    }
  }

  return (
    <Panel className="p-5">
      <Kicker>Varredura de mercado</Kicker>
      <h2 className="mt-1 text-lg font-semibold">Planilha de nome e custo</h2>

      {isAdmin && (
      <form className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_auto] lg:items-end" onSubmit={(e) => void criar(e)}>
        <label className="text-sm font-medium">Nome da rodada
          <Input name="name" className="mt-1" placeholder="Ex.: Triagem inverno" />
        </label>
        <label className="text-sm font-medium">Planilha CSV (colunas Nome e Custo)
          <Input name="csv" type="file" required accept=".csv,text/csv" className="mt-1 file:mr-3" />
        </label>
        <Button type="submit" disabled={enviando}>{enviando ? "Importando…" : "Importar"}</Button>
      </form>
      )}

      {mensagem && <p role="status" className="mt-3 text-sm" style={{ color: "var(--green-text)" }}>{mensagem}</p>}
      {erro && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{erro}</p>}

      {comando && (
        <div className="mt-4 rounded-control border p-4" style={{ borderColor: "var(--ok)" }}>
          <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Como rodar a coleta</p>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            Abra o terminal na pasta do projeto (<code>{PASTA_DO_PROJETO}</code>) e rode os comandos abaixo.
          </p>

          <Passo
            numero={1}
            titulo="Só na primeira vez nesta máquina"
            comando={COMANDO_LOGIN}
            copiado={copiado}
            aoCopiar={setCopiado}
          >
            Abre uma janela do Chrome. Entre na sua conta do Mercado Livre e feche a janela — a sessão fica salva.
            Sem isso, o Mercado Livre pede login no meio da rodada e ela para.
          </Passo>

          <Passo
            numero={2}
            titulo="A cada rodada"
            comando={comando}
            copiado={copiado}
            aoCopiar={setCopiado}
          >
            O token já vai embutido neste comando — não precisa buscar em outro lugar. Ele expira; se der
            &quot;token inválido&quot;, volte aqui e clique em Gerar comando de novo.
          </Passo>

          <p className="mt-3 text-[11px]" style={{ color: "var(--muted)" }}>
            O robô abre uma janela do Chrome — ela precisa ficar visível, é o que faz o Mercado Livre responder.
            Cada linha no terminal é um produto: quantos anúncios, em quantos deles veio a quantidade vendida e
            quantos faltam. Se aparecer RODADA INTERROMPIDA, o ML pediu login e a rodada parou; nada do que já foi
            coletado se perde, basta rodar o mesmo comando de novo. Ao terminar, recarregue esta página: a coluna
            Coletados sobe e o veredito aparece no painel de competitividade.
          </p>
        </div>
      )}

      {scans.length > 0 ? (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead style={{ color: "var(--muted)" }}>
              <tr>
                {["Rodada", "Produtos", "Coletados", "Na fila", ""].map((coluna) => (
                  <th key={coluna} scope="col" className="pb-2 pr-3 text-xs font-bold uppercase tracking-wide">{coluna}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scans.map((scan) => (
                <tr key={scan.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                  <td className="py-3 pr-3">
                    <p className="font-medium">{scan.name}</p>
                    <p className="text-xs" style={{ color: "var(--muted)" }}>{new Date(scan.createdAt).toLocaleString("pt-BR")}</p>
                  </td>
                  <td className="py-3 pr-3 tabular-nums">{scan.total}</td>
                  <td className="py-3 pr-3 tabular-nums">{scan.comConcorrentes}</td>
                  <td className="py-3 pr-3 tabular-nums">{scan.pendentes}</td>
                  <td className="py-3">
                    <Button type="button" onClick={() => void prepararComando(scan)} disabled={scan.pendentes === 0}>
                      {scan.pendentes === 0 ? "Coleta concluída" : "Gerar comando"}
                    </Button>
                    {isAdmin && (
                      <button
                        type="button"
                        className="focus-ring ml-3 text-xs underline"
                        style={{ color: "var(--muted)" }}
                        onClick={() => void apagar(scan)}
                        disabled={apagando === scan.id}
                      >
                        {apagando === scan.id ? "apagando…" : "apagar"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
            O robô abre a busca de cada produto num navegador de verdade — é o único caminho: requisição que não
            parece navegação leva o Mercado Livre a pedir verificação de conta. Roda sem janela, em segundo plano,
            e leva cerca de 7 minutos para 100 produtos. Se o Mercado Livre pedir login no meio, a rodada para
            inteira em vez de queimar o restante, e o que faltou volta para a fila.
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm" style={{ color: "var(--muted)" }}>Nenhuma varredura neste projeto ainda.</p>
      )}
    </Panel>
  );
}
