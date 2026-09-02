"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, PanelLeft } from "lucide-react";
import { toggleNav } from "@/components/AppShell";
import { useFilteredQueue } from "@/components/products/useFilteredQueue";

// Anterior / Proximo / contador / barra de progresso da revisao.
//
// Virou client component para poder ler a FILA FILTRADA do navegador (a lista
// grava o que estava na tela; ver lib/filtered-queue.ts). Antes o servidor
// calculava a posicao na fila do PROJETO INTEIRO e ignorava o filtro: com
// "Falta revisar" mostrando 5 produtos, o "Proximo" do 3o levava pro 4o do
// projeto em vez do proximo dos 5.
//
// O servidor continua mandando a posicao no projeto e ela e usada como fallback
// (link direto, busca, fila de outro filtro) - a navegacao nunca fica sem saida.
// `children` entra ENTRE o contador e a barra de progresso porque e ali que o
// status, o "N pendentes" e o botao de pular ja moravam - a ordem visual da
// barra nao muda por causa desta refatoracao.
export function ProductQueueNav({
  projectId,
  productId,
  prevProductId,
  nextProductId,
  posicao,
  total,
  children
}: {
  projectId: string | null;
  productId: string;
  prevProductId: string | null;
  nextProductId: string | null;
  posicao: number;
  total: number;
  children?: React.ReactNode;
}) {
  const fila = useFilteredQueue(projectId, productId, {
    prevId: prevProductId,
    nextId: nextProductId,
    posicao,
    total,
    filtrada: false
  });

  const seta = "focus-ring inline-flex h-10 items-center gap-1 rounded-full border px-3 text-sm font-medium";
  const estilo = { borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" };

  return (
    <>
      <div className="flex items-center gap-1">
        {/* Abrir o menu recolhido. Mora AQUI, colado no "Anterior", e nao
            flutuando na lateral: solto no meio da tela ficava estranho, e no topo
            competia com o titulo. Como esta tela hospeda o botao, o AppShell nao
            desenha o flutuante nem abre a canaleta da esquerda
            (botaoDeMenuNaPagina). So aparece com o menu recolhido - o CSS de
            .nav-reopen cuida disso. */}
        <button
          type="button"
          onClick={toggleNav}
          title="Abrir o menu"
          aria-label="Abrir o menu"
          className="nav-reopen focus-ring mr-1 h-8 w-8 items-center justify-center rounded-control"
          style={{ color: "var(--muted)" }}
        >
          <PanelLeft size={16} />
        </button>
        {fila.prevId ? (
          <Link
            className={`${seta} hover:bg-[color:var(--line)]`}
            style={estilo}
            href={`/products/${fila.prevId}`}
            prefetch
            title="Produto anterior na lista (atalho: seta esquerda)"
          >
            <ChevronLeft size={16} /> Anterior
          </Link>
        ) : (
          <span className={`${seta} opacity-40`} style={estilo}>
            <ChevronLeft size={16} /> Anterior
          </span>
        )}
        {fila.nextId ? (
          <Link
            className={`${seta} hover:bg-[color:var(--line)]`}
            style={estilo}
            href={`/products/${fila.nextId}`}
            prefetch
            title="Próximo produto na lista (atalho: seta direita)"
          >
            Próximo <ChevronRight size={16} />
          </Link>
        ) : (
          <span className={`${seta} opacity-40`} style={estilo}>
            Próximo <ChevronRight size={16} />
          </span>
        )}
      </div>
      <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
        Revisão {fila.posicao > 0 ? fila.posicao : "-"} de {fila.total}
        {/* Sem este aviso o operador ve "2 de 5" num projeto de 300 e acha que
            perdeu produto. Diz de onde vem o numero. */}
        {fila.filtrada && (
          <span className="ml-1 font-normal" style={{ color: "var(--muted)" }} title="A fila segue o filtro que você usou na lista">
            (filtrados)
          </span>
        )}
      </p>
      {children}
      {/* Menor e encostada a direita (pedido do dono, 2026-09-01): ela ocupava
          `flex-1` e comia a barra inteira, sem espaco pras abas que subiram pra
          ca. `ml-auto` empurra pro fim da linha. */}
      <div className="ml-auto h-2 w-40 shrink-0 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
        <div
          className="h-full rounded-full"
          style={{ width: `${fila.total ? (fila.posicao / fila.total) * 100 : 0}%`, background: "var(--neon)" }}
        />
      </div>
    </>
  );
}
