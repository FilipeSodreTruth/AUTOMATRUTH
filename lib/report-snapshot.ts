// Snapshot COMPACTO do relatorio de produtos.
//
// O problema: a pagina carregava 7 mil produtos com todas as geracoes e imagens
// (~5 MB) a CADA clique de navegacao — trocar de semana refazia a consulta inteira.
// Aqui a leitura pesada acontece uma vez e vira uma lista de numeros e chaves
// (~30 mil registros minusculos), que fica em cache. Trocar de semana passa a ser
// filtro em memoria.
//
// Nada aqui depende da janela escolhida: e o retrato bruto do banco. Quem recorta
// por semana/mes sao as funcoes puras abaixo, que o page chama.
import { countsAsRequiredPhoto } from "@/lib/image-roles";
import type { FinalizedProduct } from "@/lib/product-report";
import type { Janela } from "@/lib/semana";

// Chave do projeto: id quando existe, senao o nome (projeto apagado do ledger).
export type ChaveProjeto = string;

export type SnapshotProjeto = {
  chave: ChaveProjeto;
  id: string | null;
  nome: string;
  dono: string | null;
  importados: number; // vivos + apagados
  apagados: number;
};

// Uma ocorrencia datada, ligada a um projeto.
//   p = INDICE em `projetos`, nao a chave. t = timestamp em ms, nao Date.
// Os dois por causa do cache: este snapshot e serializado a cada request, e
// 25 mil cuids + 25 mil Dates custavam mais de 1s de navegacao.
export type Marca = { p: number; t: number };

export type Snapshot = {
  projetos: SnapshotProjeto[];
  finalizados: Array<{ p: ChaveProjeto; nome: string; email: string; t: number }>;
  fotos: Marca[]; // 1 por foto aprovada que conta para a meta do projeto
  descricoes: Marca[]; // 1 por descricao GERADA pela IA (createdAt da geracao)
  atividade: Marca[]; // 1 por produto: quando mexeram nele pela ultima vez
  // As DUAS pontas do fluxo, por dia (fuso de Brasilia):
  //   descricoes  = textos GERADOS pela IA   -> o trabalho comecando no produto
  //   fotosAprov  = fotos APROVADAS na revisao -> o trabalho terminando
  // Sem isso, um produto so aparecia no dia em que FECHAVA: o Tudo Perfeita gerou
  // 130 descricoes e 398 fotos num domingo e o dia parecia quase vazio.
  eventosPorDia: Array<{ dia: string; descricoes: number; fotosAprov: number }>;
};

export const chaveDe = (projectId: string | null, projectName: string | null): ChaveProjeto =>
  projectId ?? `name:${projectName || "(sem projeto)"}`;

// Terceiro contador de foto aprovada do sistema (grafico diario e tally por
// usuario do /relatorios). A regra considera a meta do projeto e exclui tabela de medidas.
export const ehFotoQueConta = (slot: string, status: string, requiredCountOrImageSet: number | string = 4, imageSet?: string) =>
  status === "approved" && countsAsRequiredPhoto(slot, requiredCountOrImageSet, imageSet);

export function finalizadoParaSnapshot(f: FinalizedProduct) {
  return { p: chaveDe(f.projectId, f.projectName), nome: f.projectName, email: f.creditedEmail, t: f.finalizedAt.getTime() };
}

const dentro = (t: number, j: Janela) => t >= j.de.getTime() && t < j.ate.getTime();

// ---- recortes por janela (puros, testaveis sem banco) -----------------------

export type LinhaProjeto = SnapshotProjeto & {
  // Tudo abaixo e relativo a JANELA escolhida, nao a hoje.
  acumulado: number; // cadastros fechados ATE o fim da janela
  pct: number; // acumulado / importados = a barra naquela semana
  cadastros: number; // fechados DENTRO da janela (o quanto a barra andou)
  descricoes: number; // descricoes GERADAS dentro da janela
  fotos: number; // fotos APROVADAS dentro da janela
};

// Projetos em que MEXERAM na janela, com o que foi feito nela e o progresso do
// projeto NAQUELE momento.
//
// A barra usa o acumulado ATE O FIM da janela, nao o de hoje: se na semana passada
// o projeto tinha 50 de 100 e nesta fechou os outros 50, olhar a semana passada
// mostra 50% e esta mostra 100%. Com a barra fixa em "hoje" as duas semanas
// mostravam 100% e nao dava pra ver o projeto andando.
export function projetosDaJanela(s: Snapshot, janela: Janela | null): LinhaProjeto[] {
  const fim = janela ? janela.ate.getTime() : Number.MAX_SAFE_INTEGER;

  const fin = new Map<ChaveProjeto, { acumulado: number; naJanela: number }>();
  for (const f of s.finalizados) {
    const a = fin.get(f.p) ?? { acumulado: 0, naJanela: 0 };
    if (f.t < fim) a.acumulado += 1;
    if (!janela || dentro(f.t, janela)) a.naJanela += 1;
    fin.set(f.p, a);
  }

  // Indexado por posicao em s.projetos (ver Marca).
  const somaPorProjeto = (marcas: Marca[]) => {
    const n = new Array<number>(s.projetos.length).fill(0);
    for (const x of marcas) {
      if (janela && !dentro(x.t, janela)) continue;
      n[x.p] += 1;
    }
    return n;
  };
  const fotosPorProjeto = somaPorProjeto(s.fotos);
  const descricoesPorProjeto = somaPorProjeto(s.descricoes);

  const ativos = new Set<ChaveProjeto>();
  for (const m of s.atividade) if (!janela || dentro(m.t, janela)) ativos.add(s.projetos[m.p].chave);

  return s.projetos
    .map((p, i) => {
      const f = fin.get(p.chave) ?? { acumulado: 0, naJanela: 0 };
      return {
        ...p,
        acumulado: f.acumulado,
        pct: p.importados ? Math.round((f.acumulado / p.importados) * 100) : 0,
        cadastros: f.naJanela,
        descricoes: descricoesPorProjeto[i],
        fotos: fotosPorProjeto[i]
      };
    })
    .filter((p) => !janela || ativos.has(p.chave))
    .sort((a, b) => b.cadastros - a.cadastros || b.fotos - a.fotos || b.importados - a.importados);
}

export type LinhaPessoa = { email: string; cadastros: number; projetos: number; anterior: number };

export function pessoasDaJanela(s: Snapshot, janela: Janela, anterior: Janela | null): LinhaPessoa[] {
  const atual = new Map<string, { n: number; projetos: Set<ChaveProjeto> }>();
  for (const f of s.finalizados) {
    if (!dentro(f.t, janela)) continue;
    const a = atual.get(f.email) ?? { n: 0, projetos: new Set<ChaveProjeto>() };
    a.n += 1;
    a.projetos.add(f.p);
    atual.set(f.email, a);
  }
  const antes = new Map<string, number>();
  if (anterior) for (const f of s.finalizados) if (dentro(f.t, anterior)) antes.set(f.email, (antes.get(f.email) ?? 0) + 1);

  return [...atual.entries()]
    .map(([email, a]) => ({ email, cadastros: a.n, projetos: a.projetos.size, anterior: antes.get(email) ?? 0 }))
    .sort((a, b) => b.cadastros - a.cadastros);
}

export type Totais = { cadastros: number; fotos: number; projetos: number; pessoas: number };

export function totaisDaJanela(s: Snapshot, janela: Janela): Totais {
  const projetos = new Set<ChaveProjeto>();
  const pessoas = new Set<string>();
  let cadastros = 0;
  for (const f of s.finalizados) {
    if (!dentro(f.t, janela)) continue;
    cadastros += 1;
    projetos.add(f.p);
    pessoas.add(f.email);
  }
  let fotos = 0;
  for (const m of s.fotos) if (dentro(m.t, janela)) fotos += 1;
  return { cadastros, fotos, projetos: projetos.size, pessoas: pessoas.size };
}

export const diaBrt = (t: number) => new Date(t - 3 * 3_600_000).toISOString().slice(0, 10);

export type DiaDoCalendario = { descricoes: number; fotosAprov: number; fecharam: number };

// Por DIA: descricoes geradas, fotos aprovadas e cadastros que fecharam. Sao tres
// numeros diferentes de proposito — gerar, revisar e fechar quase nunca caem no
// mesmo dia, e antes so o "fechar" aparecia.
export function calendarioPorDia(s: Snapshot): Map<string, DiaDoCalendario> {
  const m = new Map<string, DiaDoCalendario>();
  const pega = (dia: string) => {
    let d = m.get(dia);
    if (!d) { d = { descricoes: 0, fotosAprov: 0, fecharam: 0 }; m.set(dia, d); }
    return d;
  };
  for (const e of s.eventosPorDia) {
    const d = pega(e.dia);
    d.descricoes += e.descricoes;
    d.fotosAprov += e.fotosAprov;
  }
  for (const f of s.finalizados) pega(diaBrt(f.t)).fecharam += 1;
  return m;
}

// Soma dos eventos dentro de uma janela (semana ou mes).
export function eventosDaJanela(s: Snapshot, janela: Janela): { descricoes: number; fotosAprov: number } {
  const de = diaBrt(janela.de.getTime());
  const ate = diaBrt(janela.ate.getTime() - 1);
  let descricoes = 0;
  let fotosAprov = 0;
  for (const e of s.eventosPorDia) {
    if (e.dia < de || e.dia > ate) continue;
    descricoes += e.descricoes;
    fotosAprov += e.fotosAprov;
  }
  return { descricoes, fotosAprov };
}

export function finalizadosDe(s: Snapshot, email: string, janela: Janela | null) {
  return s.finalizados.filter((f) => f.email === email && (!janela || dentro(f.t, janela)));
}
