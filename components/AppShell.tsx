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
// Itens do rodape (fora dos grupos): Como funciona + Configuracoes.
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
        className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium transition-colors"
        style={active
          ? { background: "var(--sidebar-item-active)", color: "white" }
          : { color: "var(--sidebar-text)" }
        }
      >
        <item.icon
          size={17}
          style={{ color: active ? "var(--neon)" : "inherit" }}
        />
        {item.label}
        {active && (
          <span
            className="ml-auto text-xs"
            style={{ color: "var(--neon)" }}
          >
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
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
          style={{ background: "var(--neon)", boxShadow: "var(--glow)" }}
        >
          <Rocket size={18} className="text-black" />
        </div>
        <div>
          <p className="text-sm font-bold leading-tight text-white">Truth Commerce</p>
          <p className="text-xs font-mono" style={{ color: "var(--sidebar-muted)" }}>Precificacao ML</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-3">
        {navGroups.map((group) => (
          <div key={group.title ?? "solo"}>
            {group.title && (
              <p
                className="mb-1 px-3 font-mono text-[10px] font-bold uppercase tracking-[.18em]"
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
      <div className="border-t px-3 pb-4 pt-3" style={{ borderColor: "var(--line-neutral)" }}>
        <div className="space-y-0.5">
          {footerNav.map((item) => renderItem(item))}
        </div>
        <div className="mt-3 flex items-center gap-3 px-3">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-black"
            style={{ background: "var(--neon)" }}
          >
            TC
          </div>
          <span className="truncate text-xs font-mono" style={{ color: "var(--sidebar-muted)" }}>
            suporte@truthcommerce.com.br
          </span>
          <ThemeToggle className="ml-auto" />
          <button
            type="button"
            title="Sair"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/10"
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
        style={{ background: "var(--sidebar-bg)", borderColor: "var(--line-neutral)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
            style={{ background: "var(--neon)" }}
          >
            <Rocket size={14} className="text-black" />
          </div>
          {/* --sidebar-bg e sempre escuro nos dois temas -> text-white aqui e seguro (nao e token variavel) */}
          <span className="shrink-0 text-sm font-bold text-white">Truth Commerce</span>
          {/* min-w-0 e obrigatorio para o item flex aceitar encolher; sem isso o overflow-x-auto
              nao tem efeito e as pills estouram a largura do header em vez de rolar internamente */}
          <div className="ml-auto flex min-w-0 gap-1 overflow-x-auto">
            {mobileNav.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium"
                  style={active
                    ? { background: "var(--sidebar-item-active)", color: "var(--neon)" }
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
