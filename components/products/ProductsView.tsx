"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, List, Loader2 } from "lucide-react";
import { ProductsViewSkeleton } from "@/components/products/ProductsViewSkeleton";

export function ProductsView({ view, children }: { view: "list" | "sheet"; children: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState(view);
  const displayedView = pending ? target : view;

  return (
    <>
      <nav className="mb-5 inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }} aria-label="Visualização dos produtos">
        {([
          { view: "list", href: "/products", label: "Lista", icon: List },
          { view: "sheet", href: "/products?view=sheet", label: "Planilha", icon: FileSpreadsheet }
        ] as const).map((tab) => {
          const selected = displayedView === tab.view;
          const loading = pending && target === tab.view;
          return (
            <Link
              key={tab.view}
              href={tab.href}
              prefetch={false}
              aria-current={selected ? "page" : undefined}
              aria-busy={loading}
              className="focus-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition active:scale-95 hover:brightness-95"
              style={selected ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
              onNavigate={(event) => {
                event.preventDefault();
                setTarget(tab.view);
                startTransition(() => router.push(tab.href));
              }}
            >
              {loading ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden /> : <tab.icon size={15} aria-hidden />}
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {pending && <ProductsViewSkeleton view={target} />}
      {/* Keep editors mounted until navigation commits, including failed or
          interrupted transitions. Hidden content cannot be edited meanwhile. */}
      <div hidden={pending}>{children}</div>
    </>
  );
}
