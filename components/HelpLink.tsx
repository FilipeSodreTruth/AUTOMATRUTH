import Link from "next/link";
import { HelpCircle } from "lucide-react";

// "?" contextual: leva a secao correspondente da pagina Como funciona.
export function HelpLink({ section, label = "Como funciona" }: { section: string; label?: string }) {
  return (
    <Link
      href={`/ajuda#${section}`}
      title={label}
      className="inline-flex h-7 w-7 items-center justify-center rounded-full border transition hover:bg-[color:var(--line)]"
      style={{ borderColor: "var(--line)", color: "var(--muted)" }}
    >
      <HelpCircle size={15} />
      <span className="sr-only">{label}</span>
    </Link>
  );
}
