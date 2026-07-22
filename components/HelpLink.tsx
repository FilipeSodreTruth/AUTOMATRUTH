import Link from "next/link";
import { HelpCircle } from "lucide-react";

// "?" contextual: abre a secao correspondente da pagina Como funciona em OUTRA
// aba — a ajuda nao pode custar o contexto da tarefa em andamento.
export function HelpLink({ section, label = "Como funciona (abre em outra aba)" }: { section: string; label?: string }) {
  return (
    <Link
      href={`/ajuda#${section}`}
      target="_blank"
      rel="noopener"
      title={label}
      className="focus-ring inline-flex h-7 w-7 items-center justify-center rounded-full border transition hover:bg-[color:var(--line)]"
      style={{ borderColor: "var(--line)", color: "var(--muted)" }}
    >
      <HelpCircle size={15} />
      <span className="sr-only">{label}</span>
    </Link>
  );
}
