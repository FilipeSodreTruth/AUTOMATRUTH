import { Chrome, Download } from "lucide-react";

export function PricingExtensionInstall() {
  return (
    <section
      className="mt-8 flex flex-wrap items-center justify-between gap-4 border-y py-4"
      aria-label="Instalacao da extensao Truth Capture"
      style={{ borderColor: "var(--line)" }}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Chrome className="mt-0.5 shrink-0" size={20} style={{ color: "var(--muted)" }} />
        <div>
          <h2 className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Extensão Truth Capture</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Instale uma vez no Chrome para selecionar e atualizar concorrentes no Mercado Livre.
          </p>
        </div>
      </div>
      <a
        href="/api/extension/download"
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
        style={{ borderColor: "var(--line)", color: "var(--ink)" }}
      >
        <Download size={15} /> Baixar extensão (.zip)
      </a>
    </section>
  );
}
