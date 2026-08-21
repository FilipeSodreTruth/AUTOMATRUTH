"use client";

// Veredito de competitividade da rodada: para cada produto da planilha, o preco
// que entrega a margem desejada cabe na faixa dos concorrentes mais vendidos?
//
// A margem e parametro da tela, nao dado gravado - por isso a tabela e carregada
// sob demanda (uma cotacao oficial por produto) em vez de vir com a pagina.

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowDown, ArrowUp, BadgeCheck, BarChart3, Bike, Check,
  DollarSign, Eye, Handshake, HelpCircle, Package, Plane, ShoppingCart, Store,
  Crown, Tag, TrendingDown, TrendingUp, Truck, Users, Zap, type LucideIcon
} from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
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
};

type Produto = {
  id: string;
  nome: string;
  codigo: string | null;
  custo: number | null;
  categoryId: string | null;
  veredito: string | null;
  bloqueio: string | null;
  precoAlvo: number | null;
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
  faltaBaixar: number | null;
  faltaBaixarPercent: number | null;
  motivos: string[];
  dimensaoAssumida: { label: string; source: "ia" | "manual"; weightG: number; heightCm: number; widthCm: number; lengthCm: number } | null;
  anuncios: Anuncio[];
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
  "amostra:sem_estatistica": "Não foi possível calcular a faixa"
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
function CardAnuncio({ anuncio }: { anuncio: Anuncio }) {
  const fora = anuncio.naoComparavel;
  return (
    <a
      href={anuncio.permalink}
      target="_blank"
      rel="noreferrer"
      className="focus-ring flex w-40 shrink-0 flex-col overflow-hidden rounded-control border transition-opacity"
      style={{ borderColor: fora ? "var(--line)" : "var(--ok)", opacity: fora ? 0.55 : 1 }}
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
  anuncios, mercado
}: {
  anuncios: Anuncio[];
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
}) {
  const naFaixa = anuncios.filter((a) => a.naFaixa);
  if (!naFaixa.length) return null;

  const porVendas = [...naFaixa].sort((a, b) => (b.vendas?.piso ?? 0) - (a.vendas?.piso ?? 0));
  const topCinco = porVendas.slice(0, 5);

  return (
    <div className="mx-auto w-full max-w-4xl rounded-control border p-3" style={{ borderColor: "var(--ok)" }}>
      <p className="text-center text-xs font-semibold" style={{ color: "var(--ink)" }}>
        Os que mais vendem ({naFaixa.length} na conta)
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {topCinco.map((anuncio) => <CardAnuncio key={anuncio.id} anuncio={anuncio} />)}
      </div>
      <p className="mt-2 text-center tabular-nums text-[11px]" style={{ color: "var(--muted)" }}>
        <strong style={{ color: "var(--ink)" }}>Entre os que vendem:</strong>{" "}
        mais barato <strong style={{ color: "var(--ok)" }}>{brl(mercado?.min)}</strong>
        {" · "}mediana <strong style={{ color: "var(--ink)" }}>{brl(mercado?.mediana)}</strong>
        {" · "}mais caro <strong style={{ color: "var(--info)" }}>{brl(mercado?.max)}</strong>
      </p>
    </div>
  );
}

// Parametros e ultimo resultado sobrevivem ao F5. Sem isto, cada recarga jogava
// fora a tabela e os anuncios, e o operador tinha que reclicar em Calcular - o
// que ainda por cima refaz uma cotacao oficial por produto.
//
// A chave carrega a VERSAO do formato. Sem ela, campo novo na resposta (menor
// preco, vendedores, internacional) chegava undefined pro operador que tinha
// cache antigo, e a tela mostrava "—" como se o dado nao existisse - falha
// silenciosa, sem erro nenhum. Suba a versao ao mudar o formato da resposta.
const VERSAO_CACHE = 3;
const CHAVE = (studyId: string) => `truth:competitividade:v${VERSAO_CACHE}:${studyId}`;

function lerGuardado<T>(chave: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const bruto = window.sessionStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as T) : null;
  } catch {
    return null;
  }
}

export function CompetitivenessPanel({ studyId }: { studyId: string }) {
  const guardado = lerGuardado<{ margem: string; imposto: string; encargo: string; tipo: string; frete: string; dados: Resposta; em: string }>(CHAVE(studyId));
  const [margem, setMargem] = useState(guardado?.margem ?? "20");
  const [imposto, setImposto] = useState(guardado?.imposto ?? "6");
  const [encargo, setEncargo] = useState(guardado?.encargo ?? "0");
  const [calculadoEm, setCalculadoEm] = useState<string | null>(guardado?.em ?? null);
  const [tipo, setTipo] = useState(guardado?.tipo ?? "classico");
  const [frete, setFrete] = useState(guardado?.frete ?? "comprador");
  const [dados, setDados] = useState<Resposta | null>(guardado?.dados ?? null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const calcular = useCallback(async () => {
    setBusy(true);
    setErro(null);
    try {
      const query = new URLSearchParams({ margem, imposto, encargo, tipo, frete });
      const response = await fetch(`/api/opportunities/studies/${studyId}/competitiveness?${query}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao calcular competitividade.");
      setDados(body);
      const em = new Date().toLocaleTimeString("pt-BR");
      setCalculadoEm(em);
      try {
        window.sessionStorage.setItem(CHAVE(studyId), JSON.stringify({ margem, imposto, encargo, tipo, frete, dados: body, em }));
      } catch {
        // sessionStorage cheio ou bloqueado: perder o cache nao pode derrubar a tela.
      }
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Falha ao calcular competitividade.");
    } finally {
      setBusy(false);
    }
  }, [studyId, margem, imposto, encargo, tipo, frete]);

  // Primeira carga sem nada guardado: calcula sozinho, senao a tela abre vazia e
  // parece que a varredura nao coletou nada.
  const jaRodou = useRef(false);
  useEffect(() => {
    if (jaRodou.current || dados) return;
    jaRodou.current = true;
    void calcular();
  }, [calcular, dados]);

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
          <label className="text-sm font-medium">Tipo de anúncio
            <Select className="mt-1" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="classico">Clássico</option>
              <option value="premium">Premium</option>
            </Select>
          </label>
          <label className="text-sm font-medium">Frete
            <Select className="mt-1" value={frete} onChange={(e) => setFrete(e.target.value)}>
              <option value="comprador">Pago pelo comprador</option>
              <option value="gratis">Frete grátis (vendedor paga)</option>
            </Select>
          </label>
          <Button type="button" onClick={() => void calcular()} disabled={busy}>
            {busy ? "Calculando…" : dados ? "Recalcular" : "Calcular"}
          </Button>
        </div>
      </div>

      <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
        O preço-alvo é o menor preço que ainda entrega a margem, já descontando comissão, frete e imposto.
        A faixa do mercado usa a <strong style={{ color: "var(--ink)" }}>mediana</strong> de até 10 anúncios, sempre
        ignorando os patrocinados. Quando o Mercado Livre publica a quantidade vendida no card, ela ordena a
        escolha — e vem em faixa (&quot;+10mil&quot;), então serve para ordenar, não como total exato. Quando não
        publica, a ordem é a de relevância do próprio ML.
      </p>

      {erro && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{erro}</p>}
      {calculadoEm && !busy && (
        <p className="mt-2 text-[11px]" style={{ color: "var(--muted)" }}>Calculado às {calculadoEm}.</p>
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
                  {["Produto", "Custo", "Preço-alvo", "Mercado (mín · mediana · máx)", "Veredito", "Falta baixar", "Anúncios"].map((coluna) => (
                    <th key={coluna} scope="col" className="pb-2 pr-3 text-xs font-bold uppercase tracking-wide">{coluna}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dados.produtos.map((produto) => {
                  const veredito = produto.veredito ? VEREDITO[produto.veredito] : null;
                  const expandido = aberto === produto.id;
                  return (
                    <Fragment key={produto.id}>
                    <tr className="border-t align-top" style={{ borderColor: "var(--line)" }}>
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
                          : <Chip tone="warn"><AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />{BLOQUEIO[produto.bloqueio ?? ""] ?? "Sem veredito"}</Chip>}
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
                        <td colSpan={7} className="pb-5 pt-1">
                          <div className="space-y-3">
                            <SimularProduto itemId={produto.id} margem={margem} imposto={imposto} encargo={encargo} />
                            <PerfilDoMercado perfil={produto.perfilDoMercado} />
                            <MaisVendidos anuncios={produto.anuncios} mercado={produto.mercado} />
                            <div className="mx-auto w-full max-w-4xl">
                              <p className="text-center text-[11px]" style={{ color: "var(--muted)" }}>
                                Faixa ordenada por {produto.rankingPor === "vendas" ? "quantidade vendida" : "relevância do ML"}
                                {produto.patrocinadosIgnorados > 0 && ` · ${produto.patrocinadosIgnorados} patrocinado(s) fora`}
                                {produto.naoComparaveis > 0 && ` · ${produto.naoComparaveis} não comparável(is) fora`}
                              </p>
                              <details className="mt-2">
                                <summary className="focus-ring cursor-pointer text-center text-[11px] font-semibold" style={{ color: "var(--muted)" }}>
                                  Todos os {produto.anuncios.length} anúncios capturados — inclui os que ficaram fora da conta
                                </summary>
                                <div className="mt-2 flex flex-wrap justify-center gap-2">
                                  {produto.anuncios.map((anuncio) => <CardAnuncio key={anuncio.id} anuncio={anuncio} />)}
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
