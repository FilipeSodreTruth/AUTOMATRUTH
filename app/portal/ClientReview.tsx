"use client";

import { useState, type RefObject } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui";
import { NoteList, type ReviewApi } from "./Review";
import { TARGET_LABEL } from "@/lib/review-phase";

function draftLabel(count: number) {
  return count === 1 ? "1 ajuste de cadastro ainda não enviado" : count + " ajustes de cadastro ainda não enviados";
}

export function ClientReview({ api, list, products, table, showCatalog }: {
  api: ReviewApi; list: RefObject<HTMLDialogElement | null>;
  products: { id: string; sku: string | null; title: string }[]; table: boolean; showCatalog: () => void;
}) {
  const { review, busy, act, error } = api;
  const editable = review.phase === "aprovado";
  const pending = review.notes.filter(n => !n.resolved);
  const drafts = editable && pending.length > 0;
  const names = new Map(products.map(p => [p.id, [p.sku,p.title].filter(Boolean).join(" · ")]));
  const sent = review.phase === "cliente_ajustes";
  const approved = review.phase === "cliente_aprovado";
  const title = approved ? "Cadastro aprovado" : sent ? "Ajustes de cadastro enviados à equipe" :
    !editable ? "Cadastro em revisão pela equipe" : drafts ? draftLabel(pending.length) : "Revisão do cadastro";
  return <>
    <section aria-label="Revisão do cadastro" className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-sm">
      <div className="mr-auto" aria-live="polite">
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-[var(--muted)]">
          {drafts ? "A equipe só recebe os ajustes de cadastro quando você envia a lista."
            : editable ? "Abra um produto para pedir ajustes de título, descrição ou foto."
            : approved ? "A aprovação do cadastro é independente dos preços."
            : "Acompanhe as correções por este mesmo link."}
        </p>
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      </div>
      {table && editable && <Button variant="ghost" onClick={showCatalog}>Ver todos os anúncios</Button>}
      {review.notes.length > 0 && <Button variant={drafts ? "primary" : "secondary"} onClick={() => list.current?.showModal()}>
        {drafts ? "Conferir e enviar (" + pending.length + ")" : "Ver ajustes de cadastro"}
      </Button>}
      {editable && !drafts && !table && <Button disabled={busy} onClick={() => {
        if (confirm("Aprovar o cadastro de todos os produtos? Os preços são aprovados separadamente.")) void act({ action: "approve" });
      }}>Aprovar cadastro</Button>}
    </section>
    <dialog ref={list} aria-label="Lista de ajustes" className="m-auto max-h-[90dvh] w-[94vw] max-w-xl rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 text-[var(--ink)] backdrop:bg-[var(--overlay)]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{drafts ? "Confira os ajustes de cadastro" : title}</h2>
        <button aria-label="Fechar lista" onClick={() => list.current?.close()}><X/></button>
      </div>
      {drafts && <p className="mb-4 text-sm text-[var(--muted)]">Ao enviar, a equipe recebe a lista inteira. Você poderá pedir novos ajustes depois da revisão.</p>}
      {(drafts ? pending : review.notes).map(n => <div key={n.id} className="mb-3">
        <p className="mb-1 break-words text-sm font-medium">{names.get(n.productId)}</p>
        <NoteList notes={[n]} role="cliente" busy={busy} act={act} removable={editable}/>
      </div>)}
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
      <div className="sticky bottom-0 flex flex-wrap gap-2 bg-[var(--panel)] pt-3">
        {drafts && <Button disabled={busy} onClick={async () => {
          if (await act({action:"return", ids:pending.map(n => n.id)})) list.current?.close();
        }}>Enviar ajustes à equipe</Button>}
        <Button variant="secondary" onClick={() => list.current?.close()}>Voltar aos produtos</Button>
      </div>
    </dialog>
  </>;
}

export function ClientProductNotes({ api, productId, photo, photoUrl, openList }: {
  api: ReviewApi; productId: string; photo: number; photoUrl?: string; openList: () => void;
}) {
  const { review, busy, error, act } = api;
  const [editing, edit] = useState(false);
  const [target, select] = useState("titulo");
  const [text, write] = useState("");
  const editable = review.phase === "aprovado";
  const notes = review.notes.filter(n => n.productId === productId);
  const drafts = editable ? notes.filter(n => !n.resolved).length : 0;
  if (!editable && !notes.length) return null;
  return <section className="mt-3 grid gap-2 text-sm" aria-label="Ajustes de cadastro">
    {editable && <button className="inline-flex items-center gap-2 justify-self-start py-1 font-medium text-[var(--accent)]"
      aria-expanded={editing} onClick={() => edit(!editing)}>
      <MessageSquarePlus size={17}/>{editing ? "Fechar formulário" : "Pedir ajuste no cadastro"}
    </button>}
    {editable && editing && <form className="grid gap-3 rounded-xl border border-[var(--line)] p-3" onSubmit={async e => {
      e.preventDefault();
      if (!text.trim() || busy) return;
      if (await act({ action:"note", productId, target, text:text.trim(), photoUrl:target === "foto" ? photoUrl : undefined })) {
        write(""); edit(false);
      }
    }}>
      <div role="group" aria-label="O que precisa mudar" className="flex flex-wrap gap-1">
        {Object.entries(TARGET_LABEL).filter(([k]) => k !== "foto" || photoUrl).map(([k,label]) =>
          <button key={k} type="button" aria-label={k === "foto" ? "Ajustar foto " + (photo+1) : undefined} aria-pressed={target === k} onClick={() => select(k)}
            className="rounded-full border border-[var(--line)] px-3 py-2 aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)]">
            {k === "foto" ? "Foto " + (photo+1) : label}
          </button>)}
      </div>
      {target === "foto" && <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
        <img src={photoUrl} alt="Foto selecionada" referrerPolicy="no-referrer" className="h-12 w-12 rounded-lg object-contain"/>
        A equipe receberá esta foto junto com o pedido.
      </div>}
      <textarea aria-label="Ajuste solicitado" required maxLength={2000} rows={3} placeholder="O que deve mudar e como deve ficar?"
        value={text} onChange={e => write(e.target.value)} className="w-full rounded-xl border border-[var(--line-neutral)] bg-transparent p-3"/>
      <p className="text-xs text-[var(--muted)]">O ajuste fica em rascunho até você enviar a lista à equipe.</p>
      <Button className="justify-self-start" type="submit" disabled={busy || !text.trim()}>Adicionar à lista</Button>
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
    </form>}
    {notes.length > 0 && <NoteList notes={notes} role="cliente" busy={busy} act={act} removable={editable}/>}
    {drafts > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line-neutral)] bg-[var(--panel-inset)] p-3">
      <div className="flex-1 basis-56" role="status">
        <p className="font-semibold text-[var(--warn)]">{draftLabel(drafts)}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">Confira a lista e envie os ajustes à equipe.</p>
      </div>
      <Button disabled={busy} onClick={openList}>Conferir e enviar ajustes</Button>
    </div>}
    {!editable && notes.length > 0 && <p role="status" className={review.phase === "cliente_ajustes" ? "font-medium text-[var(--ok)]" : "text-[var(--muted)]"}>
      {review.phase === "cliente_ajustes" ? "Ajustes de cadastro enviados à equipe" : "Histórico de ajustes do cadastro"}
    </p>}
  </section>;
}
