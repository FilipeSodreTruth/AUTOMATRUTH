"use client";

import { useState } from "react";
import { PortalShare } from "@/components/PortalShare";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, FolderOpen, FolderPlus, History, Plug, Share2, Trash2, Undo2, X } from "lucide-react";
import { Chip, CountUp, Kicker, Panel } from "@/components/hud";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";
import { OlistProjectPanel } from "@/components/OlistProjectPanel";
import { ShareProjectPanel } from "@/components/ShareProjectPanel";
import { ProjectPhotoExportButton } from "@/components/ProjectPhotoExportButton";
import { canManageErpConnection } from "@/lib/erp-connection-access";
import { IMAGE_SETS, type ImageSetId } from "@/lib/image-sets";

import { filterProjects, getProjectPeople, type ProjectPerson } from "@/lib/project-filters";

type ProjectCard = {
  participants?: ProjectPerson[];
  id: string;
  erp: "bling" | "olist";
  name: string;
  description: string | null;
  ownerLabel: string;
  isOwner: boolean;
  archived: boolean;
  deleted: boolean;
  updatedAt: string;
  total: number;
  clientRequests?: number;
  pending: number;
  generated: number;
  prohibited: number;
  baseOnly: boolean;
  requiresFullImageSet: boolean;
  imageSet: string;
};

export function ProjectsBoard({
  cards,
  trash,
  currentProjectId,
  showOwner,
  viewerIsAdmin,
  viewerIsCliente,
  viewerRole
}: {
  cards: ProjectCard[];
  trash: ProjectCard[];
  currentProjectId: string;
  showOwner: boolean;
  viewerIsAdmin: boolean;
  viewerIsCliente: boolean;
  viewerRole: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connCard, setConnCard] = useState<ProjectCard | null>(null);
  const [shareCard, setShareCard] = useState<ProjectCard | null>(null);
  // Aba ativa (lista) e ERP escolhido no form de criacao. Ambos default bling.
  const [activeErp, setActiveErp] = useState<"bling" | "olist">("bling");
  const [newErp, setNewErp] = useState<"bling" | "olist">("bling");
  const [newBaseOnly, setNewBaseOnly] = useState(false);

  const [query, setQuery] = useState("");
  const [personId, setPersonId] = useState("");
  const people = getProjectPeople([...cards, ...trash]);
  const visibleCards = filterProjects(cards, activeErp, query, personId);
  const visibleTrash = filterProjects(trash, activeErp, query, personId);
  const erpTotal = cards.filter(card => card.erp === activeErp).length;
  const trashTotal = trash.filter(card => card.erp === activeErp).length;
  const hasFilters = Boolean(query.trim() || personId);

  async function createProject() {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description, erp: newErp, baseOnly: newBaseOnly })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao criar projeto.");
      setName("");
      setDescription("");
      setNewBaseOnly(false);
      await openProject(data.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar projeto.");
      setCreating(false);
    }
  }

  async function openProject(projectId: string, destination = "/dashboard") {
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
      router.push(destination);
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

  async function toggleBaseOnly(projectId: string, baseOnly: boolean) {
    setBusyId(projectId);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseOnly: !baseOnly })
    });
    setBusyId(null);
    if (!response.ok) { setError("Falha ao atualizar o projeto."); return; }
    router.refresh();
  }

  // Escolhe explicitamente o conjunto de imagens do projeto. So aparece
  // para admin ou dono: e configuracao de projeto, nao acao de operacao.
  async function changeImageSet(projectId: string, imageSet: ImageSetId) {
    setBusyId(projectId);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageSet })
    });
    setBusyId(null);
    if (!response.ok) { setError("Falha ao mudar o conjunto de imagens."); return; }
    router.refresh();
  }

  return (
    <div className="grid gap-6">
      <Panel variant="flat" className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <FolderPlus size={18} style={{ color: "var(--muted)" }} />
          <Kicker semMenu>NOVO PROJETO</Kicker>
        </div>
        <div className="mb-3 flex gap-2">
          <Button variant={newErp === "bling" ? "primary" : "ghost"} className="px-3" onClick={() => setNewErp("bling")}>Bling</Button>
          <Button variant={newErp === "olist" ? "primary" : "ghost"} className="px-3" onClick={() => setNewErp("olist")}>Olist</Button>
        </div>
        <label className="mb-3 flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
          <input type="checkbox" checked={newBaseOnly} onChange={(e) => setNewBaseOnly(e.target.checked)} />
          Projeto apenas para cadastro base (só título e descrição, sem imagens)
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do projeto" />
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Descrição (opcional)"
            className="min-h-10 resize-y"
          />
          <Button onClick={createProject} disabled={creating || !name.trim()}>
            {creating ? "Criando..." : "Criar e abrir"}
          </Button>
        </div>
        {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      </Panel>

      <div className="flex gap-2">
        <Button variant={activeErp === "bling" ? "primary" : "ghost"} className="px-3" onClick={() => { setActiveErp("bling"); setNewErp("bling"); }}>Projetos Bling</Button>
        <Button variant={activeErp === "olist" ? "primary" : "ghost"} className="px-3" onClick={() => { setActiveErp("olist"); setNewErp("olist"); }}>Projetos Olist</Button>
      </div>

      <Panel variant="flat" className="p-4">
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <div>
            <label htmlFor="project-search" className="mb-1 block text-sm" style={{ color: "var(--ink)" }}>Buscar projetos</label>
            <Input id="project-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nome ou descrição do projeto" />
          </div>
          <div>
            <label htmlFor="project-person" className="mb-1 block text-sm" style={{ color: "var(--ink)" }}>Pessoa</label>
            <Select id="project-person" value={personId} onChange={event => setPersonId(event.target.value)}>
              <option value="">Todas as pessoas</option>
              {people.map(person => <option key={person.id} value={person.id}>{person.name ? `${person.name} (${person.email})` : person.email}</option>)}
            </Select>
          </div>
          <Button variant="ghost" disabled={!hasFilters} onClick={() => { setQuery(""); setPersonId(""); }}>Limpar filtros</Button>
        </div>
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }} aria-live="polite" aria-atomic="true">
          {visibleCards.length} de {erpTotal} projeto(s) · Lixeira: {visibleTrash.length} de {trashTotal}
        </p>
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleCards.map((card) => (
          <Panel
            key={card.id}
            variant="showcase"
            className={card.archived ? "hud-rise p-5 opacity-60" : "hud-rise p-5"}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold" style={{ color: "var(--ink)" }}>
                  {card.name}
                </h3>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Chip tone={card.erp === "olist" ? "info" : "muted"}>{card.erp === "olist" ? "Olist" : "Bling"}</Chip>
                  {card.id === currentProjectId && <Chip tone="ok">Em uso</Chip>}
                  {card.archived && <Chip tone="muted">Arquivado</Chip>}
                </div>
                {!viewerIsCliente && !card.archived && !!card.clientRequests && (
                  <button type="button" disabled={busyId === card.id} onClick={() => openProject(card.id, "/products?f=ajustes-cliente")}
                    className="focus-ring mt-2 inline-block text-sm font-medium text-[var(--warn)] hover:underline">
                    {card.clientRequests === 1 ? "1 ajuste do cliente" : card.clientRequests + " ajustes do cliente"} · Ver produtos
                  </button>
                )}
                {showOwner && (
                  <p className="mt-1.5 text-xs" style={{ color: "var(--muted)" }}>
                    {card.isOwner || viewerIsAdmin ? `Dono: ${card.ownerLabel}` : `Compartilhado por: ${card.ownerLabel}`}
                  </p>
                )}
                {card.description && <p className="mt-1 line-clamp-2 text-sm" style={{ color: "var(--muted)" }}>{card.description}</p>}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <p>
                <span style={{ color: "var(--muted)" }}>Produtos:</span>{" "}
                <span className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}><CountUp value={card.total} /></span>
              </p>
              <p>
                <span style={{ color: "var(--muted)" }}>Pendentes:</span>{" "}
                <span className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}><CountUp value={card.pending} /></span>
              </p>
              <p>
                <span style={{ color: "var(--muted)" }}>Com texto:</span>{" "}
                <span className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}><CountUp value={card.generated} /></span>
              </p>
              <p>
                <span style={{ color: "var(--muted)" }}>Proibidos:</span>{" "}
                <span
                  className="tabular-nums font-bold"
                  style={{ color: card.prohibited ? "var(--danger)" : "var(--ink)" }}
                >
                  <CountUp value={card.prohibited} />
                </span>
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {!card.archived && (
                <Button className="px-3" onClick={() => openProject(card.id)} disabled={busyId === card.id}>
                  <FolderOpen size={15} /> {busyId === card.id ? "Abrindo..." : "Abrir"}
                </Button>
              )}
              {!card.archived && (
                <Link className="focus-ring rounded-full px-3 py-2 text-sm hover:underline" href={`/portal?project=${card.id}`}>
                  Ver vitrine
                </Link>
              )}
              {!card.archived && viewerIsAdmin && (
                <Link className="focus-ring rounded-full px-3 py-2 text-sm hover:underline" href={`/revisao/${card.id}`}>
                  Revisão
                </Link>
              )}
              {!card.archived && (viewerIsAdmin || (card.isOwner && !viewerIsCliente)) && (
                <PortalShare id={card.id} name={card.name} />
              )}
              <Link
                href={`/projects/${card.id}/history`}
                className="focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium transition hover:bg-[color:var(--line)]"
                style={{ color: "var(--muted)" }}
              >
                <History size={15} /> Histórico
              </Link>
              <Button variant="ghost" className="px-3" onClick={() => setConnCard(card)} title={`Configurar o ${card.erp === "olist" ? "Olist" : "Bling"} deste projeto`}>
                <Plug size={15} /> {card.erp === "olist" ? "Olist" : "Bling"}
              </Button>
              {(card.isOwner || viewerIsAdmin) && !viewerIsCliente && (
                <Button variant="ghost" className="px-3" onClick={() => setShareCard(card)} title="Gerenciar quem tem acesso a este projeto">
                  <Share2 size={15} /> Compartilhar
                </Button>
              )}
              <Button variant="ghost" className="px-3" onClick={() => toggleArchive(card.id, card.archived)} disabled={busyId === card.id}>
                {card.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                {card.archived ? "Restaurar" : "Arquivar"}
              </Button>
              <Button variant="ghost" className="px-3" onClick={() => toggleBaseOnly(card.id, card.baseOnly)} title="Alternar cadastro base (sem imagens)">
                {card.baseOnly ? "Cadastro base" : "Fluxo completo"}
              </Button>
              {(card.isOwner || viewerIsAdmin) && !viewerIsCliente && (
                <label className="flex min-w-0 items-center gap-2 text-sm" style={{ color: "var(--muted)" }}>
                  Imagens
                  <Select
                    className="w-auto min-w-0"
                    aria-label={`Conjunto de imagens de ${card.name}`}
                    value={card.imageSet}
                    disabled={busyId === card.id}
                    onChange={(event) => changeImageSet(card.id, event.target.value as ImageSetId)}
                  >
                    {IMAGE_SETS.map((set) => <option key={set.id} value={set.id}>{set.label}</option>)}
                  </Select>
                </label>
              )}
              <Button
                variant="ghost"
                className="px-3"
                style={{ color: "var(--danger)" }}
                onClick={() => trashProject(card)}
                disabled={busyId === card.id}
                title="Mover para a lixeira (da pra restaurar)"
              >
                <Trash2 size={15} /> Lixeira
              </Button>
              {viewerIsAdmin && !viewerIsCliente && !card.baseOnly && (
                <ProjectPhotoExportButton projectId={card.id} requiresFullImageSet={card.requiresFullImageSet} />
              )}
            </div>
          </Panel>
        ))}
        {visibleCards.length === 0 && (
          <Panel
            variant="flat"
            className="p-8 text-center text-sm sm:col-span-2 xl:col-span-3"
            style={{ color: "var(--muted)" }}
          >
            {erpTotal > 0
              ? "Nenhum projeto corresponde aos filtros selecionados."
              : `Nenhum projeto ${activeErp === "olist" ? "Olist" : "Bling"} ainda. Crie o primeiro acima.`}
          </Panel>
        )}
      </div>

      {trash.length > 0 && (
        <div className="mt-2">
          <div className="mb-3 flex items-center gap-2">
            <Trash2 size={16} style={{ color: "var(--muted)" }} />
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Lixeira ({visibleTrash.length} de {trashTotal})</h2>
            <span className="text-sm" style={{ color: "var(--muted)" }}>- restaure ou exclua definitivamente</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleTrash.length === 0 && (
              <p className="text-sm sm:col-span-2 xl:col-span-3" style={{ color: "var(--muted)" }}>
                {trashTotal > 0 ? "Nenhum projeto na lixeira corresponde aos filtros selecionados." : "Nenhum projeto nesta lixeira para o ERP selecionado."}
              </p>
            )}
            {visibleTrash.map((card) => (
              <Panel key={card.id} variant="flat" className="border-dashed p-5">
                <h3 className="truncate text-base font-semibold" style={{ color: "var(--ink)" }}>{card.name}</h3>
                {showOwner && (
                  <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
                    {card.isOwner || viewerIsAdmin ? `Dono: ${card.ownerLabel}` : `Compartilhado por: ${card.ownerLabel}`}
                  </p>
                )}
                <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>{card.total} produto(s) guardado(s)</p>
                <div className="mt-4 flex gap-2">
                  <Button onClick={() => restoreFromTrash(card)} disabled={busyId === card.id}>
                    <Undo2 size={15} /> {busyId === card.id ? "..." : "Restaurar"}
                  </Button>
                  <Button variant="danger" className="ml-auto" onClick={() => deleteForever(card)} disabled={busyId === card.id} title="Excluir definitivamente (sem volta)">
                    <Trash2 size={15} /> Excluir de vez
                  </Button>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}

      {connCard && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8"
          style={{ background: "var(--overlay)" }}
          onClick={() => setConnCard(null)}
        >
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setConnCard(null)}
                className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border shadow"
                style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            {connCard.erp === "olist"
              ? (
                <OlistProjectPanel
                  projectId={connCard.id}
                  showCredentials={canManageErpConnection({
                    role: viewerRole,
                    isProjectOwner: connCard.isOwner
                  })}
                />
              )
              : <BlingProjectPanel projectId={connCard.id} />}
          </div>
        </div>
      )}

      {shareCard && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8"
          style={{ background: "var(--overlay)" }}
          onClick={() => setShareCard(null)}
        >
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShareCard(null)}
                className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border shadow"
                style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <ShareProjectPanel projectId={shareCard.id} projectName={shareCard.name} />
          </div>
        </div>
      )}
    </div>
  );
}
