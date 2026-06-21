"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, FolderOpen, FolderPlus, History, Plug, Trash2, Undo2, X } from "lucide-react";
import { Button, Card, Input, Textarea } from "@/components/ui";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";

type ProjectCard = {
  id: string;
  name: string;
  description: string | null;
  ownerLabel: string;
  archived: boolean;
  deleted: boolean;
  updatedAt: string;
  total: number;
  pending: number;
  generated: number;
  prohibited: number;
};

export function ProjectsBoard({
  cards,
  trash,
  currentProjectId,
  showOwner
}: {
  cards: ProjectCard[];
  trash: ProjectCard[];
  currentProjectId: string;
  showOwner: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blingCardId, setBlingCardId] = useState<string | null>(null);

  async function createProject() {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao criar projeto.");
      setName("");
      setDescription("");
      await openProject(data.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar projeto.");
      setCreating(false);
    }
  }

  async function openProject(projectId: string) {
    setBusyId(projectId);
    setError(null);
    try {
      const response = await fetch("/api/projects/select", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao abrir projeto.");
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao abrir projeto.");
      setBusyId(null);
    }
  }

  // Mover pra lixeira (soft-delete): nada e apagado, da pra restaurar.
  async function trashProject(card: ProjectCard) {
    const msg =
      card.total > 0
        ? `Mover o projeto "${card.name}" para a lixeira?\n\nEle some das listas mas os ${card.total} produto(s) ficam guardados - da pra restaurar depois.`
        : `Mover o projeto "${card.name}" para a lixeira? Da pra restaurar depois.`;
    if (!window.confirm(msg)) return;
    setBusyId(card.id);
    setError(null);
    const response = await fetch(`/api/projects/${card.id}`, { method: "DELETE" });
    setBusyId(null);
    if (!response.ok) {
      setError("Falha ao mover para a lixeira.");
      return;
    }
    router.refresh();
  }

  async function restoreFromTrash(card: ProjectCard) {
    setBusyId(card.id);
    setError(null);
    const response = await fetch(`/api/projects/${card.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deleted: false })
    });
    setBusyId(null);
    if (!response.ok) {
      setError("Falha ao restaurar projeto.");
      return;
    }
    router.refresh();
  }

  // Exclusao DEFINITIVA: exige digitar o nome do projeto (anti-misclick).
  async function deleteForever(card: ProjectCard) {
    const typed = window.prompt(
      `EXCLUIR DEFINITIVAMENTE "${card.name}" e seus ${card.total} produto(s). Nao tem como desfazer.\n\nDigite o nome do projeto para confirmar:`
    );
    if (typed === null) return;
    if (typed.trim() !== card.name.trim()) {
      setError("O nome digitado nao confere - exclusao cancelada.");
      return;
    }
    setBusyId(card.id);
    setError(null);
    const response = await fetch(`/api/projects/${card.id}?permanent=1`, { method: "DELETE" });
    setBusyId(null);
    if (!response.ok) {
      setError("Falha ao excluir definitivamente.");
      return;
    }
    router.refresh();
  }

  async function toggleArchive(projectId: string, archived: boolean) {
    setBusyId(projectId);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ archived: !archived })
    });
    setBusyId(null);
    if (!response.ok) {
      setError("Falha ao arquivar/restaurar projeto.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="grid gap-6">
      <Card className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <FolderPlus size={18} />
          <h2 className="text-base font-semibold">Novo projeto</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do projeto" />
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Descricao (opcional)"
            className="min-h-10 resize-y"
          />
          <Button onClick={createProject} disabled={creating || !name.trim()}>
            {creating ? "Criando..." : "Criar e abrir"}
          </Button>
        </div>
        {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
          <Card key={card.id} className={card.archived ? "p-5 opacity-60" : "p-5"}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-slate-900">
                  {card.name}
                  {card.id === currentProjectId && (
                    <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">Em uso</span>
                  )}
                  {card.archived && (
                    <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">Arquivado</span>
                  )}
                </h3>
                {showOwner && <p className="mt-0.5 text-xs text-slate-500">Dono: {card.ownerLabel}</p>}
                {card.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{card.description}</p>}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <p><span className="text-slate-500">Produtos:</span> <span className="font-semibold">{card.total}</span></p>
              <p><span className="text-slate-500">Pendentes:</span> <span className="font-semibold">{card.pending}</span></p>
              <p><span className="text-slate-500">Com texto:</span> <span className="font-semibold">{card.generated}</span></p>
              <p>
                <span className="text-slate-500">Proibidos:</span>{" "}
                <span className={card.prohibited ? "font-bold text-red-700" : "font-semibold"}>{card.prohibited}</span>
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {!card.archived && (
                <Button className="px-3" onClick={() => openProject(card.id)} disabled={busyId === card.id}>
                  <FolderOpen size={15} /> {busyId === card.id ? "Abrindo..." : "Abrir"}
                </Button>
              )}
              <Link
                href={`/projects/${card.id}/history`}
                className="focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <History size={15} /> Historico
              </Link>
              <Button variant="ghost" className="px-3" onClick={() => setBlingCardId(card.id)} title="Configurar o Bling deste projeto">
                <Plug size={15} /> Bling
              </Button>
              <Button variant="ghost" className="px-3" onClick={() => toggleArchive(card.id, card.archived)} disabled={busyId === card.id}>
                {card.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                {card.archived ? "Restaurar" : "Arquivar"}
              </Button>
              <Button variant="ghost" className="px-3 text-red-600 hover:bg-red-50" onClick={() => trashProject(card)} disabled={busyId === card.id} title="Mover para a lixeira (da pra restaurar)">
                <Trash2 size={15} /> Lixeira
              </Button>
            </div>
          </Card>
        ))}
        {cards.length === 0 && (
          <Card className="p-8 text-center text-sm text-slate-500 sm:col-span-2 xl:col-span-3">
            Nenhum projeto ainda. Crie o primeiro acima.
          </Card>
        )}
      </div>

      {trash.length > 0 && (
        <div className="mt-2">
          <div className="mb-3 flex items-center gap-2">
            <Trash2 size={16} className="text-slate-500" />
            <h2 className="text-base font-semibold text-slate-700">Lixeira ({trash.length})</h2>
            <span className="text-sm text-slate-500">- restaure ou exclua definitivamente</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {trash.map((card) => (
              <Card key={card.id} className="border-dashed bg-slate-50 p-5">
                <h3 className="truncate text-base font-semibold text-slate-700">{card.name}</h3>
                {showOwner && <p className="mt-0.5 text-xs text-slate-500">Dono: {card.ownerLabel}</p>}
                <p className="mt-2 text-sm text-slate-600">{card.total} produto(s) guardado(s)</p>
                <div className="mt-4 flex gap-2">
                  <Button onClick={() => restoreFromTrash(card)} disabled={busyId === card.id}>
                    <Undo2 size={15} /> {busyId === card.id ? "..." : "Restaurar"}
                  </Button>
                  <Button variant="danger" className="ml-auto" onClick={() => deleteForever(card)} disabled={busyId === card.id} title="Excluir definitivamente (sem volta)">
                    <Trash2 size={15} /> Excluir de vez
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {blingCardId && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-8" onClick={() => setBlingCardId(null)}>
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setBlingCardId(null)} className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-white text-slate-500 shadow hover:bg-slate-50" aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            <BlingProjectPanel projectId={blingCardId} />
          </div>
        </div>
      )}
    </div>
  );
}
