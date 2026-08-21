"use client";

// Varredura de mercado: sobe a planilha (nome + custo), dispara a coleta e
// acompanha o progresso.
//
// O loop roda AQUI, na pagina, que ja esta autenticada por sessao. A extensao so
// faz o que e insubstituivel - abrir a busca do Mercado Livre com IP residencial
// e devolver os cards. Por isso a varredura para se esta aba fechar: e a
// contrapartida de nao precisar emitir um token de extensao. A fila fica no
// servidor, entao retomar e so clicar de novo.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { Chip, Kicker, LaneBar, Panel } from "@/components/hud";
import { rodarVarredura, type ProgressoVarredura } from "@/lib/opportunities/scan-runner";

export type MarketScanView = {
  id: string;
  name: string;
  createdAt: string;
  total: number;
  pendentes: number;
  comConcorrentes: number;
};

// A ponte injetada pela extensao responde a cada pedido com o mesmo requestId.
function capturarPelaExtensao(searchUrl: string): Promise<{ ok: boolean; cards?: unknown[]; error?: string }> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    const prazo = setTimeout(() => {
      window.removeEventListener("message", aoResponder);
      resolve({ ok: false, error: "a extensão não respondeu" });
    }, 60_000);

    function aoResponder(event: MessageEvent) {
      if (event.source !== window) return;
      const dados = event.data;
      if (dados?.type !== "truth-scan-result" || dados.requestId !== requestId) return;
      clearTimeout(prazo);
      window.removeEventListener("message", aoResponder);
      resolve({ ok: dados.ok === true, cards: dados.cards, error: dados.error });
    }

    window.addEventListener("message", aoResponder);
    window.postMessage({ type: "truth-scan-capture", requestId, searchUrl }, window.origin);
  });
}

export function MarketScanPanel({ scans }: { scans: MarketScanView[] }) {
  const router = useRouter();
  const [extensaoPronta, setExtensaoPronta] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState<ProgressoVarredura | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Motivo POR PRODUTO. Sem isto a tela dizia so "N com falha" e o operador nao
  // tinha como saber se foi extensao, rede ou pagina - foi o que aconteceu no
  // primeiro teste real.
  const [falhas, setFalhas] = useState<Array<{ produto: string; motivo: string }>>([]);
  const [enviando, setEnviando] = useState(false);
  const [apagando, setApagando] = useState<string | null>(null);
  const pararRef = useRef(false);

  useEffect(() => {
    function aoAnunciar(event: MessageEvent) {
      if (event.source === window && event.data?.type === "truth-scan-ready") setExtensaoPronta(true);
    }
    window.addEventListener("message", aoAnunciar);
    // A extensao anuncia ao carregar; se a pagina montou depois, cutuca.
    window.postMessage({ type: "truth-scan-ping" }, window.origin);
    return () => window.removeEventListener("message", aoAnunciar);
  }, []);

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

  const iniciar = useCallback(async (batchId: string) => {
    pararRef.current = false;
    setRodando(true);
    setErro(null);
    setMensagem(null);
    setFalhas([]);
    try {
      const resultado = await rodarVarredura({
        batchId,
        capturar: capturarPelaExtensao,
        onProgresso: setProgresso,
        deveParar: () => pararRef.current
      });
      setMensagem(
        `Varredura ${resultado.interrompida ? "interrompida" : "concluída"}: ` +
        `${resultado.feitos} produto(s) coletado(s)` +
        (resultado.falhas ? `, ${resultado.falhas} com falha (voltam para a fila).` : ".")
      );
      setFalhas(resultado.erros);
      router.refresh();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "A varredura parou com erro.");
    } finally {
      setRodando(false);
      setProgresso(null);
    }
  }, [router]);

  async function apagar(scan: MarketScanView) {
    if (!window.confirm(`Apagar a rodada "${scan.name}" e os ${scan.total} produto(s) dela?`)) return;
    setApagando(scan.id);
    setErro(null);
    try {
      const resposta = await fetch(`/api/opportunities/scan/${scan.id}`, { method: "DELETE" });
      const body = await resposta.json().catch(() => ({}));
      if (!resposta.ok || !body.ok) throw new Error(body.error || "Falha ao apagar a varredura.");
      setMensagem(`Rodada "${scan.name}" apagada.`);
      router.refresh();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha ao apagar a varredura.");
    } finally {
      setApagando(null);
    }
  }

  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>Varredura de mercado</Kicker>
          <h2 className="mt-1 text-lg font-semibold">Planilha de nome e custo</h2>
        </div>
        <Chip tone={extensaoPronta ? "ok" : "warn"}>
          {extensaoPronta ? "Extensão conectada" : "Extensão não detectada"}
        </Chip>
      </div>

      <form className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_auto] lg:items-end" onSubmit={(e) => void criar(e)}>
        <label className="text-sm font-medium">Nome da rodada
          <Input name="name" className="mt-1" placeholder="Ex.: Triagem inverno" />
        </label>
        <label className="text-sm font-medium">Planilha CSV (colunas Nome e Custo)
          <Input name="csv" type="file" required accept=".csv,text/csv" className="mt-1 file:mr-3" />
        </label>
        <Button type="submit" disabled={enviando || rodando}>{enviando ? "Importando…" : "Importar"}</Button>
      </form>

      {!extensaoPronta && (
        <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
          A coleta depende da extensão Truth Capture instalada neste navegador: a busca do Mercado Livre precisa ser
          aberta daqui, com o seu IP, porque a API oficial de busca está bloqueada para a nossa aplicação.
        </p>
      )}

      {mensagem && <p role="status" className="mt-3 text-sm" style={{ color: "var(--green-text)" }}>{mensagem}</p>}
      {erro && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{erro}</p>}

      {falhas.length > 0 && (
        <div className="mt-3 rounded-control border p-3" style={{ borderColor: "var(--warn)" }}>
          <p className="text-xs font-semibold" style={{ color: "var(--ink)" }}>Por que falhou</p>
          <ul className="mt-1 space-y-0.5">
            {falhas.slice(0, 8).map((falha, indice) => (
              <li key={`${falha.produto}-${indice}`} className="text-[11px]" style={{ color: "var(--muted)" }}>
                <strong style={{ color: "var(--ink)" }}>{falha.produto}:</strong> {falha.motivo}
              </li>
            ))}
          </ul>
          {falhas.length > 8 && (
            <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>e mais {falhas.length - 8}.</p>
          )}
          {falhas.every((f) => /origem n[aã]o autorizada/i.test(f.motivo)) && (
            <p className="mt-2 text-[11px]" style={{ color: "var(--warn)" }}>
              Todas as falhas são de origem: a extensão instalada foi empacotada para outro endereço.
              Baixe o pacote de novo em <code>/api/extension/download</code> a partir DESTE endereço e recarregue-a.
            </p>
          )}
        </div>
      )}

      {progresso && (
        <div className="mt-4">
          <LaneBar
            label="Coleta"
            pct={Math.round((progresso.feitos / Math.max(progresso.feitos + progresso.restantes, 1)) * 100)}
          />
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
            {progresso.feitos} coletado(s) · {progresso.restantes} na fila
            {progresso.falhas > 0 && ` · ${progresso.falhas} com falha`}
            {progresso.atual && ` · lendo agora: ${progresso.atual}`}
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
                    {rodando ? (
                      <Button type="button" variant="secondary" onClick={() => { pararRef.current = true; }}>Parar</Button>
                    ) : (
                      <Button
                        type="button"
                        onClick={() => void iniciar(scan.id)}
                        disabled={!extensaoPronta || scan.pendentes === 0}
                      >
                        {scan.pendentes === 0 ? "Coleta concluída" : "Iniciar varredura"}
                      </Button>
                    )}
                    <button
                      type="button"
                      className="focus-ring ml-3 text-xs underline"
                      style={{ color: "var(--muted)" }}
                      onClick={() => void apagar(scan)}
                      disabled={rodando || apagando === scan.id}
                    >
                      {apagando === scan.id ? "apagando…" : "apagar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
            A varredura baixa a página de busca de cada produto, com intervalo de 2 segundos — 100 produtos levam cerca
            de 3 minutos e meio. Nenhuma aba é aberta. Mantenha esta aba aberta; fechando, a fila fica guardada no servidor e é só continuar
            depois. O veredito de competitividade aparece no painel abaixo.
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm" style={{ color: "var(--muted)" }}>Nenhuma varredura neste projeto ainda.</p>
      )}
    </Panel>
  );
}
