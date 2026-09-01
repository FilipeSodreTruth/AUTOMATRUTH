import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";

// Esqueleto imediato da lista de produtos. Entrar num projeto grande leva alguns
// segundos no servidor (a worklist monta a fila inteira, sem paginar); sem isto
// a tela anterior fica congelada e o clique parece nao ter funcionado.
//
// POR QUE O GRUPO (lista): `loading.tsx` cria um Suspense que cobre o segmento E
// TUDO ABAIXO dele. Solto em app/products/ ele aparecia tambem ao abrir
// /products/[id] - e mostrando o esqueleto de TABELA na tela do produto. Pior:
// passar de produto em produto (Anterior/Proximo) leva ~1,6s, espera curta em que
// trocar o conteudo por um placeholder da sensacao de MAIS lento do que segurar a
// tela anterior. O grupo isola o esqueleto na lista, que e a espera longa de
// verdade. Nao mover este arquivo para fora do grupo.
//
// Espelha a estrutura real de app/products/page.tsx + WorklistHeader +
// ProductsWorklist: cabecalho, abas Lista|Planilha, o painel de etapa (trilha de
// 5 passos + barra + acao) e a tabela com filtros e as colunas Produto / Status /
// Categoria / Acao, com a coluna de filtros a esquerda e a de acoes a direita.
// Linha alta porque a coluna Status empilha dois chips.
// Se a tela mudar de layout, este arquivo precisa acompanhar - esqueleto que nao
// bate com a tela final da um salto pior do que nao ter esqueleto.
const barra = { background: "var(--line)" };
const borda = { borderColor: "var(--line)" };

export default function Loading() {
  return (
    <AppShell role="admin">
      <div className="mb-6 flex items-center gap-2">
        <div>
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
        </div>
      </div>

      {/* Abas Lista | Planilha */}
      <div className="mb-5 inline-flex gap-1 rounded-lg border p-0.5" style={borda}>
        <div className="animate-pulse h-8 w-[4.5rem] rounded-md" style={barra} />
        <div className="animate-pulse h-8 w-[5.5rem] rounded-md opacity-40" style={barra} />
      </div>

      {/* Painel de etapa: trilha de 5 passos + barra de progresso + acao */}
      <div className="mb-6 rounded-card border p-5 shadow-soft" style={{ ...borda, background: "var(--panel)" }}>
        <div className="flex flex-wrap items-center gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex flex-1 items-center gap-2">
              <div className="animate-pulse h-6 w-6 shrink-0 rounded-full" style={barra} />
              <div className="animate-pulse h-3 w-24 rounded" style={barra} />
              {i < 4 && <div className="h-px flex-1" style={barra} />}
            </div>
          ))}
        </div>
        <div className="animate-pulse mt-5 h-1.5 w-full rounded-full" style={barra} />
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="animate-pulse h-4 w-80 max-w-full rounded" style={barra} />
          <div className="flex items-center gap-2">
            <div className="animate-pulse h-10 w-44 rounded-full" style={barra} />
            <div className="animate-pulse h-10 w-10 rounded-full" style={barra} />
          </div>
        </div>
      </div>

      {/* Filtros (esquerda) | Tabela | Acoes (direita) */}
      <div className="flex flex-col-reverse gap-4 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 overflow-hidden rounded-card border shadow-soft lg:order-2" style={{ ...borda, background: "var(--panel)" }}>
        {/* Cabecalho: PRODUTO | STATUS | CATEGORIA | ACAO */}
        <div className="flex items-center gap-4 border-b px-4 py-3" style={borda}>
          <div className="animate-pulse h-3.5 w-3.5 shrink-0 rounded-sm" style={barra} />
          <div className="animate-pulse h-2.5 w-16 rounded" style={barra} />
          <div className="animate-pulse ml-auto h-2.5 w-12 rounded" style={barra} />
          <div className="animate-pulse h-2.5 w-16 rounded" style={barra} />
          <div className="animate-pulse h-2.5 w-8 rounded" style={barra} />
        </div>

        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-start gap-4 border-b px-4 py-3.5 last:border-b-0" style={borda}>
            <div className="animate-pulse mt-1 h-3.5 w-3.5 shrink-0 rounded-sm" style={barra} />
            <div className="flex shrink-0 items-start gap-1.5">
              <div className="animate-pulse h-11 w-11 rounded-control" style={barra} />
              <div className="grid grid-cols-2 gap-0.5">
                {[0, 1, 2, 3].map((s) => (
                  <div key={s} className="animate-pulse h-5 w-5 rounded-sm" style={barra} />
                ))}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="animate-pulse h-4 w-4/5 rounded" style={barra} />
              <div className="animate-pulse mt-2 h-3 w-20 rounded" style={barra} />
            </div>
            {/* Status: dois chips empilhados, o que da a altura real da linha */}
            <div className="flex w-28 shrink-0 flex-col gap-2">
              <div className="animate-pulse h-11 w-full rounded-card" style={barra} />
              <div className="animate-pulse h-11 w-24 rounded-card" style={barra} />
            </div>
            <div className="animate-pulse mt-1 h-6 w-24 shrink-0 rounded-full" style={barra} />
            <div className="flex shrink-0 items-center gap-2">
              <div className="animate-pulse h-9 w-20 rounded-full" style={barra} />
              <div className="animate-pulse h-9 w-24 rounded-full" style={barra} />
            </div>
          </div>
        ))}
      </div>

      {/* Coluna de filtros */}
      <div className="w-full shrink-0 space-y-3 rounded-card border p-3 shadow-soft lg:order-1 lg:w-52" style={{ ...borda, background: "var(--panel)" }}>
        <div className="animate-pulse h-2.5 w-14 rounded" style={barra} />
        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <div className="animate-pulse h-2.5 w-16 rounded" style={barra} />
            <div className="animate-pulse mt-1 h-9 w-full rounded-control" style={barra} />
          </div>
        ))}
        <div className="animate-pulse h-3 w-20 rounded" style={barra} />
      </div>

      {/* Coluna de acoes */}
      <div className="w-full shrink-0 space-y-2 rounded-card border p-3 shadow-soft lg:order-3 lg:w-56" style={{ ...borda, background: "var(--panel)" }}>
        <div className="animate-pulse h-2.5 w-12 rounded" style={barra} />
        <div className="animate-pulse h-3 w-full rounded" style={barra} />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="animate-pulse h-10 w-full rounded-full" style={barra} />
        ))}
      </div>
      </div>
    </AppShell>
  );
}
