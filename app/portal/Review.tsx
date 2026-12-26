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

const canWrite = ({ role }: ReviewView) => role === "gestor";

export function ReviewBar({ api, onlyNotes, setOnlyNotes }: { api: ReviewApi; onlyNotes: boolean; setOnlyNotes: (v: boolean) => void }) {
  const { review, busy, error, act } = api;
  const open = review.notes.filter((n) => !n.resolved);
  const mine = open.filter((n) => n.origin === review.role).length;
  return <section aria-label="Revisão do cadastro" className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4">
    <div className="mr-auto min-w-0">
      <p className="font-semibold">{PHASE_LABEL[review.phase]}</p>
      <p className="text-sm text-[var(--muted)]">
        {`${review.finalized} de ${review.total} produtos prontos · `}
        {open.length === 1 ? "1 apontamento em aberto" : `${open.length} apontamentos em aberto`}
      </p>
      {error && <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
    </div>
    {open.length > 0 && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={onlyNotes} onChange={(e) => setOnlyNotes(e.target.checked)}/> Só ajustes em aberto
    </label>}
    {canWrite(review) && <>
      <Button variant="secondary" disabled={busy || !mine} onClick={() => {
        if (confirm("Devolver para o analista corrigir?")) void act({ action: "return" });
      }}>Devolver para ajustes</Button>
      <Button disabled={busy || open.length > 0 || review.phase !== "revisao"} onClick={() => {
        if (confirm("Aprovar o cadastro e liberar para o cliente?")) void act({ action: "approve" });
      }}>Aprovar cadastro</Button>
    </>}
  </section>;
}

export function NoteList({ notes, role, busy, act, removable = role === "gestor" }: { removable?: boolean; notes: ReviewNoteView[]; role: string; busy: boolean; act: ReviewApi["act"] }) {
  return <ul className="grid gap-2">
    {notes.map((n) => <li key={n.id} className="flex flex-wrap gap-3 rounded-xl border border-[var(--line)] p-3 text-sm">
      {n.photoUrl && <img src={n.photoUrl} alt="Foto apontada" referrerPolicy="no-referrer" className="h-14 w-14 shrink-0 rounded-lg object-contain"/>}
      <div className="min-w-[min(100%,9rem)] flex-1">
        <p className="text-xs text-[var(--muted)]">
          <strong style={{ color: n.resolved ? "var(--ok)" : "var(--warn)" }}>{TARGET_LABEL[n.target]}{n.resolved ? " · corrigido" : role === "cliente" && removable ? " · rascunho" : ""}</strong>
          {role !== "cliente" && <> · {n.origin === "cliente" ? "Cliente" : n.author}</>} · {new Date(n.createdAt).toLocaleDateString("pt-BR")}
        </p>
        <p className="whitespace-pre-line break-words">{n.text}</p>
      </div>
      {role !== "cliente" && <Button variant="ghost" disabled={busy} onClick={() => void act({ action: n.resolved ? "reopen" : "resolve", id: n.id })}>
        {n.resolved ? "Reabrir" : "Marcar corrigido"}
      </Button>}
      {removable && !n.resolved && n.origin === role && <Button variant="ghost" disabled={busy} onClick={() => void act({ action: "remove", id: n.id })}>{role === "cliente" ? "Remover" : "Apagar"}</Button>}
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
