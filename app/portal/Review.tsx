"use client";

import { useState } from "react";
import { Button, Select } from "@/components/ui";
import { PHASE_LABEL, TARGET_LABEL, type ReviewNoteView } from "@/lib/review-phase";
import type { ReviewView } from "@/lib/review";

export type ReviewApi = { review: ReviewView; busy: boolean; error: string; act: (body: Record<string, unknown>) => Promise<boolean> };

export function useReview(initial?: ReviewView): ReviewApi | null {
  const [review, setReview] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!review) return null;
  return { review, busy, error, act: async (body) => {
    setBusy(true);
    setError("");
    try {
      // /revisao/ID e /vitrine/CHAVE têm a mesma rota de ações logo abaixo.
      const response = await fetch(location.pathname.replace(/\/$/, "") + "/acoes", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!data.ok) throw new Error(data.error || "Não foi possível salvar. Tente de novo.");
      setReview(data.review);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar. Tente de novo.");
      return false;
    } finally { setBusy(false); }
  } };
}

const canWrite = ({ role, phase }: ReviewView) => role === "gestor" || (role === "cliente" && phase === "aprovado");

export function ReviewBar({ api, onlyNotes, setOnlyNotes }: { api: ReviewApi; onlyNotes: boolean; setOnlyNotes: (v: boolean) => void }) {
  const { review, busy, error, act } = api;
  const client = review.role === "cliente";
  const open = review.notes.filter((n) => !n.resolved);
  const mine = open.filter((n) => n.origin === review.role).length;
  const clientLabel: Partial<Record<ReviewView["phase"], string>> = {
    aprovado: "Confira os anúncios e aprove, ou peça ajustes", cliente_ajustes: "Ajustes enviados à equipe", cliente_aprovado: "Cadastro aprovado. Obrigado!"
  };
  return <section aria-label="Revisão do cadastro" className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4">
    <div className="mr-auto min-w-0">
      <p className="font-semibold">{(client && clientLabel[review.phase]) || PHASE_LABEL[review.phase]}</p>
      <p className="text-sm text-[var(--muted)]">
        {!client && `${review.finalized} de ${review.total} produtos prontos · `}
        {open.length === 1 ? "1 apontamento em aberto" : `${open.length} apontamentos em aberto`}
      </p>
      {error && <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
    </div>
    {review.notes.length > 0 && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={onlyNotes} onChange={(e) => setOnlyNotes(e.target.checked)}/> Só com apontamentos
    </label>}
    {canWrite(review) && <>
      <Button variant="secondary" disabled={busy || !mine} onClick={() => {
        if (confirm(client ? "Enviar os ajustes para a equipe?" : "Devolver para o analista corrigir?")) void act({ action: "return" });
      }}>{client ? "Pedir ajustes" : "Devolver para ajustes"}</Button>
      <Button disabled={busy || open.length > 0 || (!client && review.phase !== "revisao")} onClick={() => {
        if (confirm(client ? "Aprovar todos os anúncios deste cadastro?" : "Aprovar o cadastro e liberar para o cliente?")) void act({ action: "approve" });
      }}>Aprovar cadastro</Button>
    </>}
  </section>;
}

export function NoteList({ notes, role, busy, act }: { notes: ReviewNoteView[]; role: string; busy: boolean; act: ReviewApi["act"] }) {
  return <ul className="grid gap-2">
    {notes.map((n) => <li key={n.id} className="flex gap-3 rounded-xl border border-[var(--line)] p-3 text-sm">
      {n.photoUrl && <img src={n.photoUrl} alt="Foto apontada" referrerPolicy="no-referrer" className="h-14 w-14 shrink-0 rounded-lg object-contain"/>}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-[var(--muted)]">
          <strong style={{ color: n.resolved ? "var(--ok)" : "var(--warn)" }}>{TARGET_LABEL[n.target]}{n.resolved ? " · corrigido" : ""}</strong> · {n.author} · {new Date(n.createdAt).toLocaleDateString("pt-BR")}
        </p>
        <p className="whitespace-pre-line break-words">{n.text}</p>
      </div>
      {role !== "cliente" && <Button variant="ghost" disabled={busy} onClick={() => void act({ action: n.resolved ? "reopen" : "resolve", id: n.id })}>
        {n.resolved ? "Reabrir" : "Marcar corrigido"}
      </Button>}
      {!n.resolved && n.origin === role && <Button variant="ghost" disabled={busy} onClick={() => void act({ action: "remove", id: n.id })}>Apagar</Button>}
    </li>)}
  </ul>;
}

export function ProductNotes({ api, productId, photo, photoUrl }: { api: ReviewApi; productId: string; photo: number; photoUrl?: string }) {
  const { review, busy, error, act } = api;
  const [target, setTarget] = useState("geral");
  const [text, setText] = useState("");
  const notes = review.notes.filter((n) => n.productId === productId);
  const write = canWrite(review);
  if (!write && !notes.length) return null;
  return <section className="col-span-full grid gap-3 border-t border-[var(--line)] pt-6">
    <h3 className="text-xl font-semibold">Apontamentos</h3>
    {review.role !== "cliente" && <a className="text-sm underline" href={`/products/${productId}`} target="_blank">Abrir o produto para editar</a>}
    <NoteList notes={notes} role={review.role} busy={busy} act={act}/>
    {write && <form className="grid gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (await act({ action: "note", productId, target, text, photoUrl: target === "foto" ? photoUrl : undefined })) setText("");
    }}>
      <Select aria-label="O que precisa mudar" value={target} onChange={(e) => setTarget(e.target.value)}>
        <option value="geral">Geral</option>
        <option value="titulo">Título</option>
        <option value="descricao">Descrição</option>
        {photoUrl && <option value="foto">Foto {photo + 1} (a que está aberta)</option>}
      </Select>
      <textarea aria-label="O que está errado" placeholder="O que está errado e como deve ficar" required maxLength={2000} rows={3}
        value={text} onChange={(e) => setText(e.target.value)}
        className="w-full rounded-xl border border-[var(--line-neutral)] bg-transparent p-3 text-sm outline-none focus:border-[var(--accent)]"/>
      {error && <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
      <Button type="submit" className="justify-self-start" disabled={busy || !text.trim()}>Apontar</Button>
    </form>}
  </section>;
}
