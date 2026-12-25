"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, FolderTree, X } from "lucide-react";
import { Button, Input } from "@/components/ui";
import type { CategoryBranch } from "@/lib/ml-category-tree";
import type { MlCategoryPathEntry, MlCategorySuggestion } from "@/lib/ml-pricing-category";

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function MlCategoryTree({ onSelect }: { onSelect: (category: MlCategorySuggestion) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<MlCategoryPathEntry[]>([]);
  const [branches, setBranches] = useState<Record<string, CategoryBranch>>({});
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const current = path.at(-1);
  const id = current?.id ?? "root";
  const branch = branches[id];
  const leaf = branch?.selectable ? branch.path.at(-1) : null;

  useEffect(() => {
    if (!open || branch) return;
    const controller = new AbortController();
    const endpoint = "/api/ml/category-tree" + (current ? "?parent=" + current.id : "");
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(response.status === 401 ? "Entre novamente no AutomaTruth." :
            data.error || "Não foi possível consultar o Mercado Livre.");
          return;
        }
        setBranches(previous => ({ ...previous, [id]: data }));
      } catch {
        if (!controller.signal.aborted) setError("Não foi possível carregar este nível. Verifique a conexão.");
      }
    }
    void load();
    return () => controller.abort();
  }, [open, current, id, branch, attempt]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [current, open, filter]);

  function navigate(next: MlCategoryPathEntry[]) {
    setError("");
    setFilter("");
    setPath(next);
  }

  function confirm() {
    if (!leaf || !branch) return;
    onSelect({ categoryId: leaf.id, categoryName: leaf.name, categoryPath: branch.path, domainId: null, domainName: null });
    dialog.current?.close();
  }

  function level(depth: number): React.ReactNode {
    const parent = depth === 0 ? "root" : path[depth - 1].id;
    const group = branches[parent];
    if (!group) {
      return error ? <div role="alert" className="p-3 text-sm">{error}
        <button type="button" className="ml-2 underline" onClick={() => { setError(""); setAttempt(n => n + 1); }}>Tentar novamente</button>
      </div> : <p role="status" className="p-3 text-muted">Carregando categorias…</p>;
    }
    if (!group.children.length) return group.selectable ? null :
      <p className="p-3 text-muted">Esta categoria não aceita anúncios. Escolha outra opção.</p>;
    const term = depth === path.length ? normalize(filter) : "";
    // Manter o caminho expandido à vista e mostrar só as opções deste nível.
    // Ao chegar ao fim, preservar as categorias irmãs para comparação.
    const showSiblings = depth === path.length - 1 && branch?.children.length === 0;
    const nodes = path[depth] && !showSiblings ? [path[depth]] :
      group.children.filter(item => normalize(item.name + " " + item.id).includes(term));
    if (!nodes.length) return <p className="p-3 text-muted">Nenhum resultado neste nível.</p>;
    return <ul className={depth ? "ml-2 border-l border-line pl-1.5 sm:ml-4 sm:pl-3" : ""}>
      {nodes.map(node => {
        const expanded = path[depth]?.id === node.id;
        const selected = current?.id === node.id;
        return <li key={node.id}>
          <button type="button" aria-expanded={expanded} ref={selected && leaf ? node => node?.scrollIntoView({ block: "nearest" }) : undefined}
            className={"focus-ring flex min-h-10 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-panel-inset " +
              (expanded ? "bg-panel-inset font-semibold text-green-text" : "")}
            onClick={() => navigate(expanded ? path.slice(0,depth) : [...path.slice(0,depth),node])}>
            {selected && leaf ? <Check size={16} className="shrink-0"/> : expanded ?
              <ChevronDown size={16} className="shrink-0"/> : <ChevronRight size={16} className="shrink-0"/>}
            {node.name}
          </button>
          {expanded && level(depth+1)}
        </li>;
      })}
    </ul>;
  }

  return <>
    <Button type="button" variant="secondary" className="h-9 px-3 text-xs" aria-haspopup="dialog"
      onClick={() => { setError(""); setFilter(""); setOpen(true); dialog.current?.showModal(); }}>
      <FolderTree size={16}/> Navegar por categorias
    </Button>
    <dialog ref={dialog} aria-label="Categorias do Mercado Livre" onClose={() => setOpen(false)}
      className="m-auto w-[min(95vw,680px)] max-w-none overflow-hidden rounded-card border border-line bg-panel p-0 text-ink shadow-lift backdrop:bg-[var(--overlay)]">
      {open && <div className="flex h-[min(90dvh,700px)] flex-col text-sm">
        <header className="space-y-3 border-b border-line p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl">Categorias do Mercado Livre</h2>
            <Button type="button" variant="ghost" aria-label="Fechar" className="h-9 w-9 px-0" onClick={() => dialog.current?.close()}><X size={18}/></Button>
          </div>
          <nav aria-label="Caminho da categoria" className="flex flex-wrap items-center gap-1 text-xs">
            <button type="button" className="underline" onClick={() => navigate([])}>Departamentos</button>
            {path.map((node,i) => <span key={node.id} className="inline-flex items-center gap-1">
              <ChevronRight size={12}/>
              <button type="button" className={i===path.length-1 ? "font-semibold" : "underline"} onClick={() => navigate(path.slice(0,i+1))}>{node.name}</button>
            </span>)}
          </nav>
          {!!branch?.children.length && <Input type="search" aria-label="Filtrar neste nível" placeholder="Filtrar neste nível por nome ou código"
            value={filter} onChange={e => setFilter(e.target.value)}/>}
        </header>
        <div ref={list} className="min-h-0 flex-1 overflow-auto overscroll-contain p-2">{level(0)}</div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
          <div aria-live="polite" className="min-w-36 flex-1 text-xs text-muted">
            {leaf ? <><strong className="block text-sm text-ink">{leaf.name}</strong>{leaf.id}</> : "Abra os ramos até chegar à categoria do produto."}
          </div>
          <Button type="button" disabled={!leaf} onClick={confirm}>Usar categoria</Button>
        </footer>
      </div>}
    </dialog>
  </>;
}
