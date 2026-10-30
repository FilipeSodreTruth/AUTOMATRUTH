"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Images } from "lucide-react";
import { Button } from "@/components/ui";

export function ProjectPhotoExportButton({ projectId, requiresFullImageSet }: {
  projectId: string;
  requiresFullImageSet: boolean;
}) {
  const router = useRouter();
  const [required, setRequired] = useState(requiresFullImageSet);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setRequired(requiresFullImageSet); }, [projectId, requiresFullImageSet]);

  async function toggleRequirement() {
    if (saving) return;
    setSaving(true);
    setError(null);
    const nextRequired = !required;
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requiresFullImageSet: nextRequired })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atualizar a exigência de fotos.");
      setRequired(nextRequired);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao atualizar a exigência de fotos.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-start">
      <Button
        variant="ghost"
        className="px-3"
        style={required ? undefined : { color: "var(--green-text)" }}
        disabled={saving}
        aria-pressed={!required}
        aria-busy={saving}
        onClick={toggleRequirement}
        title={required
          ? "Liberar a exportação deste projeto com as fotos atuais aprovadas"
          : "Fotos atuais liberadas. Clique para voltar a exigir as fotos completas na exportação"}
      >
        <Images size={15} />
        {saving ? "Salvando..." : required ? "Liberar fotos atuais" : "Fotos atuais liberadas"}
      </Button>
      {error && <p role="alert" className="max-w-xs px-3 text-xs" style={{ color: "var(--danger)" }}>{error}</p>}
    </div>
  );
}
