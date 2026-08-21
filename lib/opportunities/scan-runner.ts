// Loop da varredura de mercado, rodando NA PAGINA (que ja esta autenticada por
// sessao). A extensao entra so onde e insubstituivel: abrir a busca do Mercado
// Livre com IP residencial e devolver os cards.
//
// Fica em lib/ e nao dentro do componente para ser testavel sem React: a ordem
// das chamadas, a parada e a contagem sao a parte que quebra em silencio.

export type CapturaBrowser = (searchUrl: string) => Promise<{ ok: boolean; cards?: unknown[]; error?: string }>;

export type ProgressoVarredura = {
  feitos: number;
  falhas: number;
  restantes: number;
  atual: string | null;
};

export type ResultadoVarredura = {
  feitos: number;
  falhas: number;
  interrompida: boolean;
  erros: Array<{ produto: string; motivo: string }>;
};

export type VarreduraDeps = {
  batchId: string;
  capturar: CapturaBrowser;
  /** fetch injetavel para teste. */
  fetchJson?: (url: string, corpo?: unknown) => Promise<any>;
  onProgresso?: (progresso: ProgressoVarredura) => void;
  /** Ritmo entre produtos - ver INTERVALO_PADRAO_MS. */
  intervaloMs?: number;
  dormir?: (ms: number) => Promise<void>;
  /** Devolve true para interromper antes do proximo produto. */
  deveParar?: () => boolean;
};

// Ritmo entre produtos. Desde 2026-08-21 a captura e um fetch do HTML, nao uma
// aba renderizada - bem mais leve que um carregamento completo de pagina. Ainda
// assim vai espacado: sequencia rapida demais e o padrao que o anti-bot do ML
// procura, e o risco cai na conta do proprio vendedor. 2s deixa 100 produtos em
// ~3,5 minutos.
export const INTERVALO_PADRAO_MS = 2_000;

async function postJson(url: string, corpo?: unknown) {
  const resposta = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo ?? {})
  });
  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok || json?.ok === false) throw new Error(json?.error || `HTTP ${resposta.status}`);
  return json;
}

export async function rodarVarredura(deps: VarreduraDeps): Promise<ResultadoVarredura> {
  const {
    batchId,
    capturar,
    fetchJson = postJson,
    onProgresso,
    intervaloMs = INTERVALO_PADRAO_MS,
    dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    deveParar = () => false
  } = deps;

  let feitos = 0;
  let falhas = 0;
  let interrompida = false;
  const erros: ResultadoVarredura["erros"] = [];

  for (;;) {
    if (deveParar()) { interrompida = true; break; }

    const proximo = await fetchJson(`/api/opportunities/scan/${batchId}/next`);
    if (proximo.done) break;
    // Outra aba levou o item nesta volta - so tenta de novo.
    if (proximo.retry) continue;

    const produto = proximo.item?.nome ?? proximo.item?.id ?? "produto";
    onProgresso?.({ feitos, falhas, restantes: proximo.restantes ?? 0, atual: produto });

    try {
      const captura = await capturar(proximo.item.searchUrl);
      if (!captura.ok) throw new Error(captura.error || "captura falhou");
      await fetchJson(`/api/opportunities/scan/${batchId}/capture`, {
        itemId: proximo.item.id,
        sourceUrl: proximo.item.searchUrl,
        cards: captura.cards ?? []
      });
      feitos += 1;
    } catch (erro) {
      // Falha de UM produto nao derruba a rodada: o lease do item expira e ele
      // volta pra fila. Abortar tudo por causa de uma busca lenta jogaria fora os
      // outros 99.
      falhas += 1;
      erros.push({ produto, motivo: erro instanceof Error ? erro.message : String(erro) });
    }

    onProgresso?.({ feitos, falhas, restantes: Math.max((proximo.restantes ?? 1) - 1, 0), atual: null });
    if (intervaloMs > 0) await dormir(intervaloMs);
  }

  return { feitos, falhas, interrompida, erros };
}
