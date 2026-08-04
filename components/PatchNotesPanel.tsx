import { Kicker, Panel } from "@/components/hud";
import type { PatchNote } from "@/lib/patch-notes";

function formatPatchNoteDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

// Painel estatico de "Novidades" - sem estado, sem fetch, sem rastreio de
// leitura. So renderiza o que o chamador passar em `notes` (ver PATCH_NOTES
// em lib/patch-notes.ts e a convencao de manter isso atualizado no CLAUDE.md).
export function PatchNotesPanel({ notes }: { notes: PatchNote[] }) {
  if (!notes.length) return null;
  return (
    <Panel variant="flat" className="mb-6 p-5">
      <Kicker>NOVIDADES</Kicker>
      <ul className="mt-3 space-y-3">
        {notes.map((note) => (
          <li key={`${note.date}-${note.title}`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                {formatPatchNoteDate(note.date)}
              </span>
              <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {note.title}
              </span>
            </div>
            <p className="mt-0.5 text-sm" style={{ color: "var(--muted)" }}>
              {note.description}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
