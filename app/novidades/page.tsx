import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { formatPatchNoteDate } from "@/components/PatchNotesPanel";
import { getSessionUser, isCliente } from "@/lib/session";
import { Kicker } from "@/components/hud";
import { PATCH_NOTES } from "@/lib/patch-notes";

export const dynamic = "force-dynamic";

export default async function NovidadesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>NOVIDADES</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Linha do tempo</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Tudo que mudou no AutomaTruth, da entrada mais recente até a mais antiga.
        </p>
      </div>
      <ol className="relative border-l pl-6" style={{ borderColor: "var(--line)" }}>
        {PATCH_NOTES.map((note) => (
          <li key={`${note.date}-${note.title}`} className="relative mb-8 last:mb-0">
            <span
              className="absolute -left-[29px] top-1 h-3 w-3 rounded-full border-2"
              style={{ background: "var(--panel)", borderColor: "var(--info)" }}
            />
            <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              {formatPatchNoteDate(note.date)}
            </span>
            <h2 className="mt-1 text-base font-semibold" style={{ color: "var(--ink)" }}>
              {note.title}
            </h2>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              {note.description}
            </p>
          </li>
        ))}
      </ol>
    </AppShell>
  );
}
