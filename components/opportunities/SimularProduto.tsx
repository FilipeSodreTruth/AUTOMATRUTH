"use client";

// Simulacao de UM produto, nos quatro cenarios de anuncio, no formato da tela de
// precificacao (Comissao ML / Custo dos Envios / Voce recebe / Lucro / Margem).
//
// Por que os quatro lado a lado, e nao um botao que alterna: a pergunta e "vendo
// com frete gratis ou nao?", e ela so se responde COMPARANDO. Alternando, o
// operador perde o numero anterior a cada clique.
//
// Sob demanda: sao 4 cotacoes oficiais por produto, caras demais pra rodar na
// tabela inteira.

import { useEffect, useState } from "react";
import { Package, Truck, Zap } from "lucide-react";
import { Chip } from "@/components/hud";

type Cenario = {
  chave: string;
  tipo: string;
  frete: string;
  disponivel: boolean;
  motivo: string | null;
  precoAlvo: number | null;
  comissao: number | null;
  comissaoPercent: number | null;
  frotaEnvio: number | null;
  imposto: number | null;
  encargo: number | null;
  voceRecebe: number | null;
  lucro: number | null;
  margem: number | null;
};

type Resposta = {
  produto: { nome: string; custo: number };
  dimensao: { label: string; weightG: number; source: string } | null;
  mercado: { min: number | null; mediana: number | null; max: number | null; naFaixa: number } | null;
  cenarios: Cenario[];
};

const brl = (v: number | null | undefined) =>
  v == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

// Cabe no mercado se o preco-alvo nao passa da mediana de quem vende.
function veredito(preco: number | null, mediana: number | null | undefined, min: number | null | undefined) {
  if (preco == null || mediana == null) return null;
  if (min != null && preco <= min) return { texto: "Abaixo do mais barato", tone: "ok" as const };
  if (preco <= mediana) return { texto: "Dentro da faixa", tone: "info" as const };
  return { texto: "Acima da mediana", tone: "danger" as const };
}

export function SimularProduto({
  itemId, margem, imposto, encargo, mercadoAtual
}: {
  itemId: string; margem: string; imposto: string; encargo: string;
  mercadoAtual?: Resposta["mercado"];
}) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelado = false;
    setBusy(true);
    setErro(null);
    const query = new URLSearchParams({ margem, imposto, encargo });
    fetch(`/api/opportunities/scan/item/${itemId}/simular?${query}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok || !body.ok) throw new Error(body.error || "Falha ao simular.");
        if (!cancelado) setDados(body);
      })
      .catch((e) => { if (!cancelado) setErro(e instanceof Error ? e.message : "Falha ao simular."); })
      .finally(() => { if (!cancelado) setBusy(false); });
    return () => { cancelado = true; };
  }, [itemId, margem, imposto, encargo]);

  if (busy) return <p className="text-center text-[11px]" style={{ color: "var(--muted)" }}>Simulando cenários…</p>;
  if (erro) return <p role="alert" className="text-center text-[11px]" style={{ color: "var(--warn)" }}>{erro}</p>;
  if (!dados) return null;

  const mercado = mercadoAtual === undefined ? dados.mercado : mercadoAtual;

  return (
    <div className="mx-auto w-full max-w-4xl rounded-control border p-4" style={{ borderColor: "var(--line)" }}>
      <p className="flex items-center justify-center gap-1.5 text-xs font-semibold" style={{ color: "var(--ink)" }}>
        <Package className="h-4 w-4" aria-hidden /> Simular este produto — custo {brl(dados.produto.custo)}
      </p>
      {mercado && (
        <p className="mt-1 text-center text-[11px]" style={{ color: "var(--muted)" }}>
          Mercado de quem vende ({mercado.naFaixa} anúncios): {brl(mercado.min)} · mediana{" "}
          <strong style={{ color: "var(--ink)" }}>{brl(mercado.mediana)}</strong> · {brl(mercado.max)}
        </p>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {dados.cenarios.map((c) => {
          const v = veredito(c.precoAlvo, mercado?.mediana, mercado?.min);
          return (
            <div
              key={c.chave}
              className="rounded-control border p-3"
              style={{ borderColor: v?.tone === "ok" ? "var(--ok)" : "var(--line)", opacity: c.disponivel ? 1 : 0.6 }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--ink)" }}>
                  {c.frete === "Frete grátis"
                    ? <Zap className="h-3.5 w-3.5" style={{ color: "var(--green-text)" }} aria-hidden />
                    : <Truck className="h-3.5 w-3.5" aria-hidden />}
                  {c.tipo} · {c.frete}
                </p>
                {v && c.disponivel && <Chip tone={v.tone}>{v.texto}</Chip>}
              </div>

              {c.disponivel ? (
                <>
                  <p className="mt-2 tabular-nums text-lg font-semibold" style={{ color: "var(--ink)" }}>
                    {brl(c.precoAlvo)}
                  </p>
                  <p className="text-[10px]" style={{ color: "var(--muted)" }}>preço para a margem desejada</p>

                  <table className="mt-2 w-full text-left text-[11px]">
                    <tbody style={{ color: "var(--muted)" }}>
                      <tr>
                        <td className="py-0.5">Comissão ML</td>
                        <td className="py-0.5 text-right tabular-nums" style={{ color: "var(--ink)" }}>
                          {brl(c.comissao)}{c.comissaoPercent ? ` · ${c.comissaoPercent}%` : ""}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Custo dos envios</td>
                        <td className="py-0.5 text-right tabular-nums" style={{ color: "var(--ink)" }}>{brl(c.frotaEnvio)}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Imposto</td>
                        <td className="py-0.5 text-right tabular-nums" style={{ color: "var(--ink)" }}>{brl(c.imposto)}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Você recebe</td>
                        <td className="py-0.5 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{brl(c.voceRecebe)}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5">Lucro líquido</td>
                        <td className="py-0.5 text-right tabular-nums font-semibold" style={{ color: "var(--green-text)" }}>
                          {brl(c.lucro)} · {pct(c.margem)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </>
              ) : (
                // Acima do piso do ML o frete gratis e OBRIGATORIO: o cenario
                // "comprador paga" nao existe la, e dizer isso e mais util que um
                // "indisponivel" seco. Mas quem decide e o MOTIVO, nao o rotulo do
                // cenario - dizer "exige frete gratis" numa falha de cotacao manda o
                // operador atras de um limite do ML que nao foi o que aconteceu.
                <p className="mt-2 text-[11px]" style={{ color: "var(--warn)" }}>
                  {c.motivo?.includes("obrigatório")
                    ? "Neste preço o Mercado Livre exige frete grátis — este cenário não existe."
                    : `Cotação indisponível: ${c.motivo ?? "sem detalhe"}`}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {dados.dimensao && (
        <p className="mt-3 text-center text-[10px]" style={{ color: "var(--muted)" }}>
          Frete cotado com a embalagem típica de {dados.dimensao.label}: {dados.dimensao.weightG}g
          {dados.dimensao.source === "ia" && " · estimado por IA"}
        </p>
      )}
    </div>
  );
}
