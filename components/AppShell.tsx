"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Bot, Boxes, Cable, FileSpreadsheet, FolderKanban, HelpCircle, KeyRound, LayoutDashboard, Link2, LogOut, Rocket, Search, Settings, Tags } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

type NavItem = { href: string; label: string; icon: typeof FolderKanban };
const navGroups: Array<{ title: string | null; items: NavItem[] }> = [
  {
    title: "Fluxo",
    items: [
      { href: "/projects", label: "Projetos", icon: FolderKanban },
      { href: "/import", label: "Importar", icon: FileSpreadsheet },
      { href: "/products", label: "Produtos", icon: Boxes },
      { href: "/dashboard", label: "Progresso", icon: LayoutDashboard }
    ]
  },
  {
    title: "Conexões",
    items: [
      { href: "/robo", label: "Robô de fotos", icon: Bot },
      { href: "/bling", label: "Bling", icon: Link2 },
      { href: "/olist", label: "Olist", icon: Cable }
    ]
  },
  {
    title: "Análises",
    items: [
      { href: "/sourcing", label: "Análise de produtos", icon: Search },
      { href: "/ranking", label: "Ranking", icon: BarChart3 },
      { href: "/precificacao", label: "Precificação", icon: Tags }
    ]
  }
];
// Itens do rodapé (fora dos grupos): Como funciona + Configurações.
const footerNav: NavItem[] = [
  { href: "/criar-apps", label: "Criar apps (Bling/Olist)", icon: KeyRound },
  { href: "/ajuda", label: "Como funciona", icon: HelpCircle },
  { href: "/settings", label: "Configurações", icon: Settings }
];

function SidebarContent() {
  const pathname = usePathname();

  const renderItem = (item: NavItem) => {
    const active = pathname === item.href || pathname.startsWith(item.href + "/");
    return (
      <Link
        key={item.href}
        href={item.href}
        className="focus-ring flex items-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-colors ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]"
        style={active
          ? { background: "var(--sidebar-item-active)", color: "var(--sidebar-accent)" }
          : { color: "var(--sidebar-text)" }
        }
      >
        <item.icon size={17} />
        {item.label}
        {active && (
          <span className="ml-auto text-xs">
            ▸
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <div className="mb-8 flex items-center gap-3 px-4 pt-6">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--sidebar-accent)", color: "var(--sidebar-bg)" }}
        >
          <Rocket size={18} />
        </div>
        <div>
          <p className="text-sm font-bold leading-tight" style={{ color: "var(--sidebar-text)" }}>Truth Commerce</p>
          <p className="text-xs" style={{ color: "var(--sidebar-muted)" }}>Precificação ML</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-3">
        {navGroups.map((group) => (
          <div key={group.title ?? "solo"}>
            {group.title && (
              <p
                className="mb-1 px-3 text-[11px] font-bold uppercase tracking-[.2em]"
                style={{ color: "var(--sidebar-muted)" }}
              >
                {group.title}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => renderItem(item))}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="border-t px-3 pb-4 pt-3" style={{ borderColor: "var(--sidebar-item-active)" }}>
        <div className="space-y-0.5">
          {footerNav.map((item) => renderItem(item))}
        </div>
        <div className="mt-3 flex items-center gap-3 px-3">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            style={{ background: "var(--sidebar-accent)", color: "var(--sidebar-bg)" }}
          >
            TC
          </div>
          <span className="truncate text-xs" style={{ color: "var(--sidebar-muted)" }}>
            suporte@truthcommerce.com.br
          </span>
          <ThemeToggle className="ml-auto !border-[color:var(--sidebar-muted)] !bg-[color:var(--sidebar-bg)] !text-[color:var(--sidebar-text)] hover:!bg-[color:var(--sidebar-item-active)] ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]" />
          <button
            type="button"
            title="Sair"
            className="focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[color:var(--sidebar-item-active)] ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]"
            style={{ color: "var(--sidebar-muted)" }}
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              window.location.href = "/login";
            }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const mobileNav = [...navGroups.flatMap((g) => g.items), ...footerNav];
  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      {/* Sidebar desktop */}
      <aside
        className="fixed inset-y-0 left-0 hidden w-56 lg:block"
        style={{ background: "var(--sidebar-bg)" }}
      >
        <SidebarContent />
      </aside>

      {/* Mobile topbar */}
      <header
        className="sticky top-0 z-20 border-b px-4 py-3 lg:hidden"
        style={{ background: "var(--sidebar-bg)", borderColor: "var(--sidebar-item-active)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            style={{ background: "var(--sidebar-accent)", color: "var(--sidebar-bg)" }}
          >
            <Rocket size={14} />
          </div>
          <span className="shrink-0 text-sm font-bold" style={{ color: "var(--sidebar-text)" }}>Truth Commerce</span>
          {/* min-w-0 é obrigatório para o item flex aceitar encolher; sem isso o overflow-x-auto
              não tem efeito e as pills estouram a largura do header em vez de rolar internamente */}
          <div className="ml-auto flex min-w-0 gap-1 overflow-x-auto">
            {mobileNav.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="focus-ring shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]"
                  style={active
                    ? { background: "var(--sidebar-item-active)", color: "var(--sidebar-accent)" }
                    : { color: "var(--sidebar-text)" }
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      <div className="lg:pl-56">
        <main className="p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
