"use client";

// Veredito de competitividade da rodada: para cada produto da planilha, o preco
// que entrega a margem desejada cabe na faixa dos concorrentes mais vendidos?
//
// A margem e parametro da tela, nao dado gravado - por isso a tabela e carregada
// sob demanda (uma cotacao oficial por produto) em vez de vir com a pagina.

import { Fragment, useCallback, useRef, useState } from "react";
import {
  AlertTriangle, ArrowDown, ArrowUp, BadgeCheck, BarChart3, Bike, Check,
  DollarSign, Eye, Handshake, HelpCircle, Package, Plane, ShoppingCart, Store,
  Crown, Tag, TrendingDown, TrendingUp, Truck, Users, Zap, type LucideIcon
} from "lucide-react";
import { Button, Input } from "@/components/ui";
import { Chip, Kicker, Panel } from "@/components/hud";
import { SimularProduto } from "./SimularProduto";
import type { Tone } from "@/lib/hud";

type Vendas = { piso: number; aproximado: boolean };

type Anuncio = {
  id: string;
  titulo: string;
  preco: number;
  permalink: string;
  vendedor: string | null;
  full: boolean | null;
  vendas: Vendas | null;
  logistica: string | null;
  foto: string | null;
  provavelPremium: boolean | null;
  naoComparavel: string | null;
  naFaixa: boolean;
  excluidoManualmente?: boolean;
};

type Produto = {
  id: string;
  nome: string;
  codigo: string | null;
  custo: number | null;
  categoryId: string | null;
  veredito: string | null;
  bloqueio: string | null;
  bloqueioDetalhe: string | null;
  cenarioUsado?: string | null;
  cenarios?: Record<string, { precoAlvo: number | null; veredito: string | null; motivos: string[]; indisponivelPor: string | null }>;
  precoAlvo: number | null;
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
  faltaBaixar: number | null;
  faltaBaixarPercent: number | null;
  motivos: string[];
  dimensaoAssumida: { label: string; source: "ia" | "manual"; weightG: number; heightCm: number; widthCm: number; lengthCm: number } | null;
  anuncios: Anuncio[];
  selecaoManual?: boolean;
  comparacaoAtualizadaEm?: string | null;
  semFaixaDeVendas: number;
  patrocinadosIgnorados: number;
  naoComparaveis: number;
  rankingPor: "vendas" | "relevancia";
  logisticaDoMercado: Array<{ label: string; total: number }>;
  perfilDoMercado: {
    total: number;
    logistica: Array<{ label: string; total: number }>;
    freteGratis: number;
    lojaOficial: number;
    internacional: number;
    provavelPremium: number;
    provavelClassico: number;
    comVendaConhecida: number;
    vendasSomadas: number;
    menorPreco: number | null;
    maiorPreco: number | null;
    vendedores: number;
    comVendedorConhecido: number;
  };
};

type Resposta = {
  revisao?: string;
  calculadoEm?: string | null;
  calculadoPor?: string | null;
  categoriasSemDimensao: string[];
  resumo: { contagem: Record<string, number>; bloqueios: Record<string, number> };
  produtos: Produto[];
};

const VEREDITO: Record<string, { label: string; tone: Tone; icone: LucideIcon }> = {
  muito_competitivo: { label: "Muito competitivo", tone: "ok", icone: TrendingUp },
  competitivo: { label: "Competitivo", tone: "info", icone: Check },
  nao_competitivo: { label: "Não competitivo", tone: "danger", icone: TrendingDown },
  sem_dados: { label: "Sem dados", tone: "muted", icone: HelpCircle }
};

const BLOQUEIO: Record<string, string> = {
  custo_ausente: "Custo ausente na planilha",
  categoria_ausente: "Categoria não definida",
  dimensao_nao_cadastrada: "Categoria sem peso/dimensão cadastrados",
  cotacao_indisponivel: "Cotação oficial indisponível",
  sem_concorrente: "Nenhum concorrente capturado"
};

const MOTIVO: Record<string, string> = {
  "veredito:abaixo_do_menor_preco": "Abaixo do menor preço do mercado",
  "veredito:dentro_da_faixa": "Dentro da faixa do mercado",
  "veredito:acima_da_mediana": "Acima da mediana do mercado",
  "confianca:dispersao_alta": "Preços muito dispersos — a busca pode ter trazido produto errado",
  "confianca:tem_outlier": "Há preço fora da curva na amostra",
  "amostra:abaixo_do_minimo": "Concorrentes insuficientes para calcular",
  "amostra:sem_estatistica": "Não foi possível calcular a faixa",
  "amostra:manual_pequena": "Comparação manual com amostra pequena: menos de 5 anúncios selecionados"
};

const brl = (value: number | null | undefined) =>
  value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

const vendasLabel = (vendas: Vendas | null) =>
  vendas ? `${vendas.aproximado ? "+" : ""}${new Intl.NumberFormat("pt-BR").format(vendas.piso)}` : "—";

// Os anuncios que mais vendem, com o teto e o piso de quem vende de verdade.
// Existe porque "mediana R$62" nao responde a pergunta do comprador: ate quanto
// da pra cobrar, e qual o menor preco que ainda vende. O mais caro ENTRE OS QUE
// VENDEM e o teto util - o maximo do mercado inteiro costuma ser um anuncio caro
// que nao vende nada.
const NAO_COMPARAVEL: Record<string, string> = {
  kit_vs_unidade: "kit — o produto é unidade",
  unidade_vs_kit: "unidade — o produto é kit",
  familia_diferente: "outro tipo de peça",
  publico_diferente: "outro público",
  grade_diferente: "outra grade",
  tecido_diferente: "outro tecido",
  usado: "produto usado"
};

// Card no formato do Mercado Livre: foto, preço, vendas e logística. Ver o
// anúncio é o que permite ao operador julgar se a comparação faz sentido - uma
// linha de texto esconde que "Kit 6" e "peça avulsa" nao sao a mesma coisa.
function CardAnuncio({ anuncio, disabled, onSelectionChange, onSelectOnly }: {
  anuncio: Anuncio;
  disabled?: boolean;
  onSelectionChange?: (id: string, selected: boolean) => void;
  onSelectOnly?: (id: string) => void;
}) {
  const fora = anuncio.naoComparavel;
  return (
    <article
      className="flex w-40 shrink-0 flex-col overflow-hidden rounded-control border"
      style={{ borderColor: onSelectionChange ? anuncio.naFaixa ? "var(--ok)" : "var(--line)" : fora ? "var(--line)" : "var(--ok)" }}
    >
      {onSelectionChange && (
        <div className="border-b p-2 text-[11px]" style={{ borderColor: "var(--line)" }}>
          <label className="flex cursor-pointer items-center gap-2" style={{ color: "var(--ink)" }}>
            <input type="checkbox" checked={anuncio.naFaixa} disabled={disabled}
              aria-label={`Comparar ${anuncio.titulo}`}
              onChange={e => onSelectionChange(anuncio.id, e.target.checked)} />
            Usar na comparação
          </label>
          <button type="button" disabled={disabled} className="focus-ring mt-1 text-[10px] underline disabled:opacity-50"
            aria-label={`Usar só ${anuncio.titulo}`} style={{ color: "var(--info)" }} onClick={() => onSelectOnly?.(anuncio.id)}>Usar só este</button>
        </div>
      )}
    <a
      href={anuncio.permalink}
      target="_blank"
      rel="noreferrer"
      className="focus-ring flex flex-1 flex-col transition-opacity"
      style={{ opacity: onSelectionChange ? anuncio.naFaixa ? 1 : 0.6 : fora ? 0.55 : 1 }}
    >
      <div className="flex h-32 items-center justify-center" style={{ background: "var(--panel-inset)" }}>
        {anuncio.foto
          ? <img src={anuncio.foto} alt="" className="max-h-32 max-w-full object-contain" loading="lazy" />
          : <span className="text-[10px]" style={{ color: "var(--muted)" }}>sem foto</span>}
      </div>
      <div className="p-2">
        <p className="tabular-nums text-sm font-semibold" style={{ color: "var(--ink)" }}>{brl(anuncio.preco)}</p>
        <p className="mt-0.5 flex items-center gap-1 text-[10px]" style={{ color: "var(--muted)" }}>
          <ShoppingCart className="h-3 w-3" aria-hidden />{vendasLabel(anuncio.vendas)}
          {anuncio.logistica && (
            <>
              <span aria-hidden>·</span>
              {anuncio.logistica === "Full"
                ? <Zap className="h-3 w-3" style={{ color: "var(--green-text)" }} aria-hidden />
                : <Truck className="h-3 w-3" aria-hidden />}
              {anuncio.logistica}
            </>
          )}
        </p>
        {anuncio.provavelPremium && (
          <p className="mt-0.5 flex items-center gap-1 text-[10px]" style={{ color: "var(--warn)" }}>
            <Crown className="h-3 w-3" aria-hidden /> provavelmente Premium
          </p>
        )}
        <p className="mt-1 line-clamp-2 text-[10px] leading-tight" style={{ color: "var(--ink)" }}>{anuncio.titulo}</p>
        {fora && (
          <p className="mt-1 text-[10px]" style={{ color: "var(--warn)" }}>
            fora: {NAO_COMPARAVEL[fora] ?? fora}
          </p>
        )}
      </div>
    </a>
    </article>
  );
}

// Retrato do mercado comparavel, em blocos com icone.
//
// NAO traz Classico/Premium por concorrente: `listing_type_id` tem ZERO
// ocorrencias na pagina de busca (verificado em 2026-08-21) e nao ha
// gold_special/gold_pro no HTML - isso so vem da API, que responde 403 pra esta
// aplicacao. A tela diz isso, porque a ausencia sem explicacao parece bug.

const ICONE_LOGISTICA: Record<string, LucideIcon> = {
  Full: Zap,
  Flex: Bike,
  Coleta: Truck,
  "Agência": Store,
  "Agência / Correios": Store,
  "Combinado com o vendedor": Handshake,
  "Não informado": HelpCircle
};

function Bloco({ icone: Icone, rotulo, valor, tom }: {
  icone: LucideIcon; rotulo: string; valor: string | number; tom?: string;
}) {
  return (
    <div className="rounded-control border px-3 py-2 text-center" style={{ borderColor: "var(--line)", minWidth: 96 }}>
      <Icone className="mx-auto h-4 w-4" style={{ color: tom ?? "var(--muted)" }} aria-hidden />
      <p className="mt-1 text-[10px]" style={{ color: "var(--muted)" }}>{rotulo}</p>
      <p className="tabular-nums text-base font-semibold" style={{ color: tom ?? "var(--ink)" }}>{valor}</p>
    </div>
  );
}

function Secao({ icone: Icone, titulo, children }: {
  icone: LucideIcon; titulo: string; children: React.ReactNode;
}) {
  return (
    <div className="mt-3">
      <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--ink)" }}>
        <Icone className="h-3.5 w-3.5" aria-hidden /> {titulo}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}

function PerfilDoMercado({ perfil }: { perfil: Produto["perfilDoMercado"] }) {
  if (!perfil || perfil.total === 0) return null;
  return (
    <div className="mx-auto w-full max-w-4xl rounded-control border p-4" style={{ borderColor: "var(--line)" }}>
      <p className="flex items-center justify-center gap-1.5 text-xs font-semibold" style={{ color: "var(--ink)" }}>
        <BarChart3 className="h-4 w-4" aria-hidden /> Perfil dos {perfil.total} anúncios comparáveis
      </p>

      <Secao icone={Package} titulo="Logística de entrega">
        {perfil.logistica.length
          ? perfil.logistica.map((l) => (
              <Bloco key={l.label} icone={ICONE_LOGISTICA[l.label] ?? Truck} rotulo={l.label} valor={l.total}
                tom={l.label === "Full" ? "var(--green-text)" : undefined} />
            ))
          : <p className="text-[11px]" style={{ color: "var(--muted)" }}>o Mercado Livre não publicou a logística nesta busca</p>}
      </Secao>

      <Secao icone={Crown} titulo="Tipo de anúncio (estimado)">
        <Bloco icone={Crown} rotulo="Premium ≈" valor={perfil.provavelPremium} tom="var(--warn)" />
        <Bloco icone={BadgeCheck} rotulo="Clássico ≈" valor={perfil.provavelClassico} tom="var(--info)" />
      </Secao>

      <Secao icone={Tag} titulo="Outras informações">
        <Bloco icone={Truck} rotulo="Frete grátis" valor={perfil.freteGratis} />
        <Bloco icone={BadgeCheck} rotulo="Loja oficial" valor={perfil.lojaOficial} />
        <Bloco icone={Plane} rotulo="Internacional" valor={perfil.internacional} />
        <Bloco
          icone={Users}
          rotulo={perfil.comVendedorConhecido ? `Vendedores (de ${perfil.comVendedorConhecido})` : "Vendedores"}
          valor={perfil.vendedores || "—"}
        />
      </Secao>

      <Secao icone={DollarSign} titulo="Preço entre os comparáveis">
        <Bloco icone={ArrowDown} rotulo="Menor preço" valor={brl(perfil.menorPreco)} tom="var(--ok)" />
        <Bloco icone={ArrowUp} rotulo="Maior preço" valor={brl(perfil.maiorPreco)} tom="var(--info)" />
        <Bloco icone={ShoppingCart} rotulo="Vendas somadas" valor={new Intl.NumberFormat("pt-BR").format(perfil.vendasSomadas)} />
        <Bloco icone={Eye} rotulo="Com venda conhecida" valor={`${perfil.comVendaConhecida}/${perfil.total}`} />
      </Secao>

      <p className="mt-3 text-center text-[10px]" style={{ color: "var(--muted)" }}>
        Vendas somadas é um <strong style={{ color: "var(--ink)" }}>mínimo</strong>: o Mercado Livre publica faixa
        (&quot;+500&quot;), então cada anúncio entra pelo piso. <strong style={{ color: "var(--ink)" }}>Clássico
        e Premium são estimativa</strong>: o Mercado Livre não publica o tipo de anúncio na busca, então usamos o
        parcelamento sem juros — que é o que o Premium paga — como indício.
      </p>
    </div>
  );
}

function MaisVendidos({
  anuncios, mercado, manual
}: {
  anuncios: Anuncio[];
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
  manual?: boolean;
}) {
  const naFaixa = anuncios.filter((a) => a.naFaixa);
  if (!naFaixa.length) return null;

  const porVendas = [...naFaixa].sort((a, b) => (b.vendas?.piso ?? 0) - (a.vendas?.piso ?? 0));

  return (
    <div className="mx-auto w-full max-w-4xl rounded-control border p-3" style={{ borderColor: "var(--ok)" }}>
      <p className="text-center text-xs font-semibold" style={{ color: "var(--ink)" }}>
        {manual ? `${naFaixa.length} anúncio(s) escolhido(s) para a comparação` : `Os ${naFaixa.length} que mais vendem — é o preço deles que forma a mediana`}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {porVendas.map((anuncio) => <CardAnuncio key={anuncio.id} anuncio={anuncio} />)}
      </div>
      <p className="mt-2 text-center tabular-nums text-[11px]" style={{ color: "var(--muted)" }}>
        <strong style={{ color: "var(--ink)" }}>{manual ? "Entre os selecionados:" : "Entre os que vendem:"}</strong>{" "}
        mais barato <strong style={{ color: "var(--ok)" }}>{brl(mercado?.min)}</strong>
        {" · "}mediana <strong style={{ color: "var(--ink)" }}>{brl(mercado?.mediana)}</strong>
        {" · "}mais caro <strong style={{ color: "var(--info)" }}>{brl(mercado?.max)}</strong>
      </p>
    </div>
  );
}

// O ultimo veredito vem GRAVADO no banco (SourcingBatch.competitivenessJson) e
// chega como prop da pagina. Antes ficava em sessionStorage: sobrevivia ao F5,
// mas so na aba de quem calculou - o colega abria a mesma rodada e via a tela
// vazia, com um botao que custa uma cotacao oficial por produto pra apertar.
export type VereditoGuardado = Resposta & {
  parametros?: {
    desiredMarginPercent?: number;
    taxPercent?: number;
    extraFixedFee?: number;
  };
};

const texto = (valor: number | undefined, padrao: string) =>
  typeof valor === "number" && Number.isFinite(valor) ? String(valor) : padrao;

export function CompetitivenessPanel({ studyId, guardado }: { studyId: string; guardado: VereditoGuardado | null }) {
  const parametros = guardado?.parametros;
  const [margem, setMargem] = useState(texto(parametros?.desiredMarginPercent, "20"));
  const [imposto, setImposto] = useState(texto(parametros?.taxPercent, "6"));
  const [encargo, setEncargo] = useState(texto(parametros?.extraFixedFee, "0"));
  const [dados, setDados] = useState<Resposta | null>(guardado);
  const [aberto, setAberto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [selecaoSalvando, setSelecaoSalvando] = useState<string | null>(null);
  const selecaoEmAndamento = useRef(false);
  const [erroSelecao, setErroSelecao] = useState<{ itemId: string; message: string; conflito: boolean } | null>(null);
  const [parametrosCalculados, setParametrosCalculados] = useState(parametros);
  const parametrosAlterados = Boolean(dados) && (
    Number(margem.replace(",", ".")) !== (parametrosCalculados?.desiredMarginPercent ?? 20) ||
    Number(imposto.replace(",", ".")) !== (parametrosCalculados?.taxPercent ?? 6) ||
    Number(encargo.replace(",", ".")) !== (parametrosCalculados?.extraFixedFee ?? 0)
  );

  // Planilha so existe pra rodada calculada com os quatro cenarios E JA GRAVADA:
  // `dados` e o parcial do stream, mas o download le o que esta no banco. Sem
  // exigir `calculadoEm` (que so chega no evento "fim") o botao acendia no meio
  // do recalculo e baixava a rodada ANTERIOR, com outra margem.
  const temCenarios = Boolean(
    !busy && !selecaoSalvando && !erroSelecao && !parametrosAlterados && dados?.calculadoEm && dados?.produtos?.length && dados.produtos[0].cenarios
  );
  const avisoDaPlanilha = busy
    ? "Aguarde o fim do cálculo — a planilha sai da rodada gravada no fim."
    : erroSelecao ? "Confirme a seleção salva ou recalcule a rodada antes de baixar a planilha."
    : "Recalcule a rodada para gerar a planilha";

  const [progresso, setProgresso] = useState<{ pronto: number; total: number } | null>(null);

  // A resposta vem em NDJSON: uma linha por produto, na ordem em que a cotacao
  // fica pronta. Pintamos a tabela enquanto o servidor ainda calcula - com 162
  // produtos, esperar o fim deixava a tela em branco por minutos.
  const calcular = useCallback(async () => {
    setBusy(true);
    setErro(null);
    setProgresso(null);
    let parcial: Resposta = { categoriasSemDimensao: [], resumo: { contagem: {}, bloqueios: {} }, produtos: [] };
    let novosParametros = parametrosCalculados;
    setDados(parcial);
    try {
      const query = new URLSearchParams({ margem, imposto, encargo });
      const response = await fetch(`/api/opportunities/studies/${studyId}/competitiveness?${query}`, { method: "POST" });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Falha ao calcular competitividade.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sobra = "";
      let terminou = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sobra += decoder.decode(value, { stream: true });
        const linhas = sobra.split("\n");
        // A ultima pode estar cortada no meio - fica pro proximo pedaco.
        sobra = linhas.pop() ?? "";
        for (const linha of linhas) {
          if (!linha.trim()) continue;
          const evento = JSON.parse(linha);
          if (evento.tipo === "inicio") {
            novosParametros = evento.parametros;
            setProgresso({ pronto: 0, total: evento.total });
            continue;
          }
          if (evento.tipo === "erro") throw new Error(evento.error);
          if (evento.tipo === "produto") {
            parcial = { ...parcial, produtos: [...parcial.produtos, evento.produto] };
            setProgresso((atual) => (atual ? { ...atual, pronto: parcial.produtos.length } : atual));
          } else if (evento.tipo === "fim") {
            parcial = { ...parcial, resumo: evento.resumo, categoriasSemDimensao: evento.categoriasSemDimensao, calculadoEm: evento.calculadoEm, calculadoPor: evento.calculadoPor, revisao: evento.revisao };
            terminou = true;
          } else {
            continue;
          }
          setDados(parcial);
        }
      }

      // A rodada so vira resultado da equipe quando fecha inteira - o servidor
      // grava no fim do fio, e quem abrir a tela depois ve isto sem recalcular.
      if (!terminou) throw new Error("A conexao caiu antes de terminar. Clique em Recalcular.");
      setParametrosCalculados(novosParametros);
      setErroSelecao(null);
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Falha ao calcular competitividade.");
    } finally {
      setBusy(false);
      setProgresso(null);
    }
  }, [studyId, margem, imposto, encargo, parametrosCalculados]);

  async function selecionarAnuncios(produto: Produto, selectedIds: string[]) {
    if (busy || selecaoEmAndamento.current || parametrosAlterados || !dados?.calculadoEm) return;
    selecaoEmAndamento.current = true;
    setSelecaoSalvando(produto.id);
    setErroSelecao(null);
    try {
      const response = await fetch(`/api/opportunities/scan/item/${produto.id}/comparables`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ selectedIds, expectedRevision: dados.revisao ?? dados.calculadoEm })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok || body.produto?.id !== produto.id || !body.resumo) {
        throw Object.assign(new Error(body.error || "Não foi possível salvar a seleção. A última seleção salva foi mantida."), { status: response.status });
      }
      setDados(atual => atual ? { ...atual, revisao: body.revisao, resumo: body.resumo, produtos: atual.produtos.map(p => p.id === produto.id ? body.produto : p) } : atual);
    } catch (error) {
      setErroSelecao({ itemId: produto.id, message: error instanceof Error ? error.message : "Falha ao salvar a seleção.",
        conflito: error instanceof Error && "status" in error && error.status === 409 });
    } finally {
      selecaoEmAndamento.current = false;
      setSelecaoSalvando(null);
    }
  }

  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>Competitividade</Kicker>
          <h2 className="mt-1 text-lg font-semibold">Meu preço cabe no mercado?</h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">Margem desejada %
            <Input className="mt-1 w-24 tabular-nums" inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} />
          </label>
          <label className="text-sm font-medium">Imposto %
            <Input className="mt-1 w-24 tabular-nums" inputMode="decimal" value={imposto} onChange={(e) => setImposto(e.target.value)} />
          </label>
          <label className="text-sm font-medium">Embalagem R$
            <Input className="mt-1 w-24 tabular-nums" inputMode="decimal" value={encargo} onChange={(e) => setEncargo(e.target.value)} />
          </label>
          <Button type="button" onClick={() => void calcular()} disabled={busy || Boolean(selecaoSalvando)}>
            {busy ? "Calculando…" : dados ? "Recalcular" : "Calcular"}
          </Button>
          {/* Rodada calculada antes dos quatro cenarios nao vira planilha: a
              coluna nao existe no que foi gravado, e inventar celula vazia
              esconderia que o dado esta incompleto. */}
          <a
            className="focus-ring inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold"
            style={
              temCenarios
                ? { background: "var(--panel)", color: "var(--ink)", border: "1px solid var(--line)" }
                : { background: "var(--panel)", color: "var(--muted)", border: "1px solid var(--line)", pointerEvents: "none", opacity: 0.5 }
            }
            aria-disabled={!temCenarios}
            title={temCenarios ? "Baixa a rodada inteira em CSV" : avisoDaPlanilha}
            href={temCenarios ? `/api/opportunities/studies/${studyId}/competitiveness/planilha` : undefined}
          >
            Baixar planilha
          </a>
          {/* Texto VISIVEL: o bloco desabilitado usa pointerEvents none, que mata
              o hover - o tooltip nativo nunca dispara e o operador so via um botao
              cinza sem saber que recalcular resolve. */}
          {!temCenarios && (
            <p className="max-w-[15rem] text-[11px]" style={{ color: "var(--muted)" }}>{avisoDaPlanilha}</p>
          )}
        </div>
      </div>

      <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
        O preço-alvo é o menor preço que ainda entrega a margem, já descontando comissão, frete e imposto.
        A comparação automática usa a <strong style={{ color: "var(--ink)" }}>mediana</strong> de até 10 anúncios,
        ignorando os patrocinados. Ao expandir um produto, você pode escolher exatamente quais anúncios entram
        na conta; as alterações são salvas e o resultado é atualizado automaticamente. Quando o Mercado Livre publica a quantidade vendida no card, ela ordena a
        escolha — e vem em faixa (&quot;+10mil&quot;), então serve para ordenar, não como total exato. Quando não
        publica, a ordem é a de relevância do próprio ML. A tabela usa sempre o cenário base —
        <strong style={{ color: "var(--ink)" }}> Clássico, frete pago pelo comprador</strong> — e assume frete grátis
        só quando o Mercado Livre o torna obrigatório naquele preço. Clássico × Premium e as duas modalidades de
        frete ficam na simulação de cada produto, ao expandir a linha.
      </p>

      {erro && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{erro}</p>}
      {progresso && (
        <p className="mt-2 text-[11px] tabular-nums" style={{ color: "var(--muted)" }}>
          Calculando… {progresso.pronto} de {progresso.total}. A tabela vai preenchendo sozinha.
        </p>
      )}
      {dados?.calculadoEm && !busy && (
        <p className="mt-2 text-[11px] tabular-nums" style={{ color: "var(--muted)" }}>
          {dados.produtos.length} produtos · calculado {new Date(dados.calculadoEm).toLocaleString("pt-BR")}
          {dados.calculadoPor ? ` por ${dados.calculadoPor}` : ""}. Fica salvo para todo mundo do projeto.
        </p>
      )}
      {!dados && !busy && (
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>
          Nenhum veredito calculado nesta rodada ainda. Clique em Calcular — leva alguns minutos (uma cotação
          oficial por produto) e o resultado fica salvo para todo mundo do projeto.
        </p>
      )}

      {dados && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(VEREDITO).map(([key, { label, tone, icone: Icone }]) =>
              dados.resumo.contagem[key]
                ? <Chip key={key} tone={tone}><Icone className="mr-1 inline h-3 w-3" aria-hidden />{label}: {dados.resumo.contagem[key]}</Chip>
                : null
            )}
            {dados.resumo.contagem.bloqueado > 0 && <Chip tone="warn">Sem veredito: {dados.resumo.contagem.bloqueado}</Chip>}
          </div>

          {dados.categoriasSemDimensao.length > 0 && (
            <p className="mt-3 rounded-control border p-3 text-xs" style={{ borderColor: "var(--warn)", color: "var(--muted)" }}>
              <strong style={{ color: "var(--ink)" }}>Categorias sem peso/dimensão cadastrados:</strong>{" "}
              {dados.categoriasSemDimensao.join(", ")}. Sem esse cadastro não há cotação de frete, e sem frete não há
              veredito — esses produtos ficaram de fora em vez de receber um valor chutado.
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead style={{ color: "var(--muted)" }}>
                <tr>
                  {["#", "Produto", "Custo", "Preço-alvo", "Mercado (mín · mediana · máx)", "Veredito", "Falta baixar", "Anúncios"].map((coluna) => (
                    <th key={coluna} scope="col" className="pb-2 pr-3 text-xs font-bold uppercase tracking-wide">{coluna}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dados.produtos.map((produto, indice) => {
                  const veredito = produto.veredito ? VEREDITO[produto.veredito] : null;
                  const expandido = aberto === produto.id;
                  return (
                    <Fragment key={produto.id}>
                    <tr className="border-t align-top" style={{ borderColor: "var(--line)" }}>
                      {/* Numerador: com 162 linhas iguais, sem ele nao da pra saber
                          se voce esta no produto 10 ou no 100. */}
                      <td className="py-3 pr-3 tabular-nums text-xs" style={{ color: "var(--muted)" }}>
                        {indice + 1}
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-medium">{produto.nome}</p>
                        {produto.codigo && <p className="text-xs" style={{ color: "var(--muted)" }}>{produto.codigo}</p>}
                        {produto.dimensaoAssumida && (
                          <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
                            Frete por {produto.dimensaoAssumida.label}: {produto.dimensaoAssumida.weightG}g ·{" "}
                            {produto.dimensaoAssumida.heightCm}×{produto.dimensaoAssumida.widthCm}×{produto.dimensaoAssumida.lengthCm}cm
                            {produto.dimensaoAssumida.source === "ia" && " · estimado por IA"}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-3 tabular-nums">{brl(produto.custo)}</td>
                      <td className="py-3 pr-3 tabular-nums font-semibold">{brl(produto.precoAlvo)}</td>
                      <td className="py-3 pr-3 tabular-nums">
                        {produto.mercado
                          ? `${brl(produto.mercado.min)} · ${brl(produto.mercado.mediana)} · ${brl(produto.mercado.max)}`
                          : "—"}
                      </td>
                      <td className="py-3 pr-3">
                        {veredito
                          ? <Chip tone={veredito.tone}><veredito.icone className="mr-1 inline h-3 w-3" aria-hidden />{veredito.label}</Chip>
                          : <Chip tone="warn"><AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />{produto.selecaoManual && produto.bloqueio === "sem_concorrente"
                            ? "Nenhum anúncio selecionado" : BLOQUEIO[produto.bloqueio ?? ""] ?? "Sem veredito"}</Chip>}
                        {/* O motivo cru do motor de preco - "Cotacao indisponivel"
                            sozinho nao diz o que consertar. */}
                        {produto.cenarioUsado === "classico_gratis" && (
                          <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
                            Cotado com frete grátis — obrigatório do ML neste preço.
                          </p>
                        )}
                        {produto.bloqueioDetalhe && (
                          <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>{produto.bloqueioDetalhe}</p>
                        )}
                        {produto.motivos.slice(1).map((motivo) => (
                          <p key={motivo} className="mt-1 text-[11px]" style={{ color: "var(--warn)" }}>{MOTIVO[motivo] ?? motivo}</p>
                        ))}
                      </td>
                      <td className="py-3 pr-3 tabular-nums" style={{ color: (produto.faltaBaixar ?? 0) > 0 ? "var(--danger)" : "var(--muted)" }}>
                        {produto.faltaBaixar != null && produto.faltaBaixar > 0
                          ? `${brl(produto.faltaBaixar)} (${produto.faltaBaixarPercent}%)`
                          : "—"}
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          className="focus-ring text-xs underline"
                          style={{ color: "var(--info)" }}
                          onClick={() => setAberto(expandido ? null : produto.id)}
                        >
                          {produto.anuncios.length} {expandido ? "· ocultar" : "· ver"}
                        </button>
                      </td>
                    </tr>
                    {expandido && (
                      <tr style={{ borderColor: "var(--line)" }}>
                        <td colSpan={8} className="pb-5 pt-1">
                          <div className="space-y-3">
                            <SimularProduto itemId={produto.id} margem={margem} imposto={imposto} encargo={encargo}
                              mercadoAtual={produto.mercado ? { ...produto.mercado, naFaixa: produto.anuncios.filter(a => a.naFaixa).length } : null} />
                            <PerfilDoMercado perfil={produto.perfilDoMercado} />
                            <MaisVendidos anuncios={produto.anuncios} mercado={produto.mercado} manual={produto.selecaoManual} />
                            <div className="mx-auto w-full max-w-4xl">
                              <div className="mb-3 rounded-control border p-3 text-center text-xs" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                                <p className="font-semibold" style={{ color: "var(--ink)" }}>Escolha os anúncios usados na comparação</p>
                                <p className="mt-1">Marque os produtos equivalentes ou use “Usar só este”. Os desmarcados ficam fora da conta e podem ser incluídos novamente.</p>
                                <p className="mt-1">{produto.anuncios.filter(a => a.naFaixa).length} selecionado(s) · {produto.selecaoManual ? "seleção manual salva" : "seleção automática"}</p>
                                {produto.selecaoManual && produto.anuncios.filter(a => a.naFaixa).length < 5 && (
                                  <p className="mt-1" style={{ color: "var(--warn)" }}>{produto.anuncios.some(a => a.naFaixa)
                                    ? "Amostra pequena: comparação baseada em menos de 5 anúncios escolhidos por você."
                                    : "Nenhum anúncio selecionado. Marque pelo menos um para voltar a comparar."}</p>
                                )}
                                {parametrosAlterados && <p className="mt-1" style={{ color: "var(--warn)" }}>Recalcule para aplicar os novos parâmetros antes de revisar os anúncios.</p>}
                                {!busy && !dados.calculadoEm && <p className="mt-1" style={{ color: "var(--warn)" }}>Conclua o cálculo da rodada antes de revisar os anúncios.</p>}
                                {selecaoSalvando === produto.id && <p role="status" className="mt-1">Salvando seleção e recalculando comparação…</p>}
                                {erroSelecao?.itemId === produto.id && <p role="alert" className="mt-1" style={{ color: "var(--danger)" }}>{erroSelecao.message}</p>}
                                {erroSelecao?.itemId === produto.id && erroSelecao.conflito && <button type="button" className="focus-ring mt-1 underline" onClick={() => window.location.reload()}>Recarregar resultado atualizado</button>}
                                <button type="button" className="focus-ring mt-2 text-[11px] underline disabled:opacity-50"
                                  disabled={busy || Boolean(selecaoSalvando) || parametrosAlterados || !dados.calculadoEm || !produto.anuncios.some(a => a.naFaixa)}
                                  onClick={() => void selecionarAnuncios(produto, [])}>Desmarcar todos</button>
                              </div>
                              <p className="text-center text-[11px]" style={{ color: "var(--muted)" }}>
                                {produto.selecaoManual ? "Comparação com os anúncios selecionados manualmente" : `Faixa ordenada por ${produto.rankingPor === "vendas" ? "quantidade vendida" : "relevância do ML"}`}
                                {produto.patrocinadosIgnorados > 0 && ` · ${produto.patrocinadosIgnorados} patrocinado(s) fora`}
                                {produto.naoComparaveis > 0 && ` · ${produto.naoComparaveis} não comparável(is) fora`}
                              </p>
                              <details className="mt-2" open>
                                <summary className="focus-ring cursor-pointer text-center text-[11px] font-semibold" style={{ color: "var(--muted)" }}>
                                  Todos os {produto.anuncios.length} anúncios capturados — inclui os que ficaram fora da conta
                                </summary>
                                <div className="mt-2 flex flex-wrap justify-center gap-2">
                                  {[...produto.anuncios]
                                    .sort((a, b) => (b.vendas?.piso ?? -1) - (a.vendas?.piso ?? -1))
                                    .map((anuncio) => <CardAnuncio key={anuncio.id} anuncio={anuncio}
                                      disabled={busy || Boolean(selecaoSalvando) || parametrosAlterados || !dados.calculadoEm}
                                      onSelectOnly={id => void selecionarAnuncios(produto, [id])}
                                      onSelectionChange={(id, selected) => void selecionarAnuncios(produto, produto.anuncios
                                        .filter(a => a.id === id ? selected : a.naFaixa).map(a => a.id))} />)}
                                </div>
                              </details>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
