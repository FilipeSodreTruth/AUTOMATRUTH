"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Upload, X } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export type CategoryRow = {
  id: string;
  name: string;
  needsExtraPhotos: boolean;
  referencePhoto1Url: string | null;
  referencePhoto2Url: string | null;
  productCount: number;
};

export type CategoryProduct = { id: string; name: string; categoryId: string | null };

export function CategoriesPanel({
  projectId,
  initialCategories,
  products
}: {
  projectId: string;
  initialCategories: CategoryRow[];
  products: CategoryProduct[];
}) {
  const router = useRouter();
  // Sem estado local pra lista - o Server Component pai reconsulta e passa props
  // novas a cada router.refresh() (toda mutacao termina com isso), entao renderiza
  // direto de initialCategories em vez de copiar pra um useState que nunca e
  // atualizado (setCategories nao existia mais - o painel congelava na 1a carga).
  const categories = initialCategories;
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const skipSaveRef = useRef(false);
  const [openProductsFor, setOpenProductsFor] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [productBusyId, setProductBusyId] = useState<string | null>(null);

  async function setProductCategory(productId: string, categoryId: string | null) {
    setProductBusyId(productId);
    setError(null);
    const res = await fetch(`/api/products/${productId}/category`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId })
    });
    setProductBusyId(null);
    if (!res.ok) { setError("Falha ao atualizar categoria do produto."); return; }
    router.refresh();
  }

  async function createCategory() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/categories`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar categoria.");
      setName("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar categoria.");
    } finally {
      setCreating(false);
    }
  }

  async function renameCategory(category: CategoryRow) {
    if (skipSaveRef.current) { skipSaveRef.current = false; return; }
    const trimmed = draftName.trim();
    setEditingId(null);
    if (!trimmed || trimmed === category.name) return;
    setBusyId(category.id);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: trimmed })
    });
    setBusyId(null);
    if (!res.ok) { setError("Falha ao renomear categoria."); return; }
    router.refresh();
  }

  async function toggleNeedsExtra(category: CategoryRow) {
    setBusyId(category.id);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ needsExtraPhotos: !category.needsExtraPhotos })
    });
    setBusyId(null);
    if (!res.ok) { setError("Falha ao atualizar categoria."); return; }
    router.refresh();
  }

  async function deleteCategory(category: CategoryRow) {
    if (!window.confirm(`Apagar a categoria "${category.name}"? Os produtos dela ficam sem categoria.`)) return;
    setBusyId(category.id);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) { setError("Falha ao apagar categoria."); return; }
    router.refresh();
  }

  async function uploadPhoto(category: CategoryRow, slot: 1 | 2, file: File) {
    setBusyId(category.id);
    setError(null);
    const form = new FormData();
    form.append("slot", String(slot));
    form.append("file", file);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}/photo`, { method: "POST", body: form });
    setBusyId(null);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) { setError(data.error || "Falha ao subir a foto."); return; }
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-5 grid gap-3 rounded-card border p-4 sm:grid-cols-[2fr_auto]" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da categoria nova" />
        <Button onClick={createCategory} disabled={creating || !name.trim()}>{creating ? "Criando..." : "Criar categoria"}</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => (
          <Panel key={category.id} variant="flat" className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              {editingId === category.id ? (
                <Input
                  autoFocus
                  className="h-7 py-0 text-sm font-semibold"
                  value={draftName}
                  disabled={busyId === category.id}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => renameCategory(category)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.currentTarget.blur(); }
                    if (e.key === "Escape") { skipSaveRef.current = true; setEditingId(null); }
                  }}
                />
              ) : (
                <p
                  className="cursor-pointer font-semibold"
                  style={{ color: "var(--ink)" }}
                  title="Clique para renomear"
                  onClick={() => { setEditingId(category.id); setDraftName(category.name); }}
                >
                  {category.name}
                </p>
              )}
              <button onClick={() => deleteCategory(category)} disabled={busyId === category.id} className="text-[color:var(--danger)]" title="Apagar categoria">
                <Trash2 size={15} />
              </button>
            </div>
            <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>
              {category.productCount} produto(s)
              {" · "}
              <button
                type="button"
                className="hover:underline"
                style={{ color: "var(--info)" }}
                onClick={() => { setOpenProductsFor(openProductsFor === category.id ? null : category.id); setProductSearch(""); }}
              >
                {openProductsFor === category.id ? "Fechar" : "Produtos"}
              </button>
            </p>
            {openProductsFor === category.id && (
              <div className="mb-3 rounded-control border p-2" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
                <div className="mb-2 max-h-40 space-y-1 overflow-y-auto">
                  {products.filter((p) => p.categoryId === category.id).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-xs" style={{ color: "var(--ink)" }}>
                      <span className="truncate">{p.name}</span>
                      <button
                        type="button"
                        title="Remover da categoria"
                        disabled={productBusyId === p.id}
                        onClick={() => setProductCategory(p.id, null)}
                        className="shrink-0 text-[color:var(--danger)]"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                  {!products.some((p) => p.categoryId === category.id) && (
                    <p className="text-xs" style={{ color: "var(--muted)" }}>Nenhum produto nesta categoria.</p>
                  )}
                </div>
                <Input
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Buscar produto para adicionar..."
                  className="mb-2 h-7 text-xs"
                />
                {productSearch.trim() && (
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {products
                      .filter((p) => p.categoryId !== category.id && p.name.toLowerCase().includes(productSearch.trim().toLowerCase()))
                      .slice(0, 30)
                      .map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2 text-xs" style={{ color: "var(--ink)" }}>
                          <span className="truncate">{p.name}</span>
                          <button
                            type="button"
                            disabled={productBusyId === p.id}
                            onClick={() => setProductCategory(p.id, category.id)}
                            className="shrink-0 hover:underline"
                            style={{ color: "var(--info)" }}
                          >
                            Adicionar
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
            <label className="mb-3 flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
              <input type="checkbox" checked={!category.needsExtraPhotos} disabled={busyId === category.id} onChange={() => toggleNeedsExtra(category)} />
              Não precisa de fotos extra
            </label>
            {category.needsExtraPhotos && (
              <div className="grid grid-cols-2 gap-2">
                {([1, 2] as const).map((slot) => {
                  const url = slot === 1 ? category.referencePhoto1Url : category.referencePhoto2Url;
                  return (
                    <label key={slot} className="relative flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-control border text-center text-xs" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={url} alt={`Referência ${slot}`} className="h-full w-full rounded-control object-cover" />
                      ) : (
                        <>
                          <Upload size={16} />
                          <span>Referência {slot}</span>
                        </>
                      )}
                      <input type="file" accept="image/*" className="hidden" disabled={busyId === category.id}
                        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void uploadPhoto(category, slot, file); }} />
                    </label>
                  );
                })}
              </div>
            )}
            {category.needsExtraPhotos && (!category.referencePhoto1Url || !category.referencePhoto2Url) && (
              <Chip tone="warn">Faltam fotos</Chip>
            )}
          </Panel>
        ))}
        {!categories.length && (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma categoria ainda — importe uma planilha para a IA classificar, ou crie uma acima.</p>
        )}
      </div>
      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
