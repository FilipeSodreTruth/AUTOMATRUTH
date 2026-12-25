"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Presentation, BarChart3, Bot, Boxes, Cable, ChevronRight, PanelLeft, Loader2, FileSpreadsheet, FolderKanban, HelpCircle, KeyRound, LayoutDashboard, LayoutTemplate, Link2, LogOut, ScanBarcode, Search, Settings, Tags, Users } from "lucide-react";
import { ImageLightbox } from "@/components/ImageLightbox";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: typeof FolderKanban };
type NavGroup = { title: string | null; items: NavItem[] };
const navGroups: NavGroup[] = [
  {
    title: "Fluxo",
    items: [
      { href: "/projects", label: "Projetos", icon: FolderKanban },
      { href: "/import", label: "Importar", icon: FileSpreadsheet },
      { href: "/products", label: "Produtos", icon: Boxes },
      { href: "/codigo-barras", label: "Código de barra", icon: ScanBarcode },
      { href: "/dashboard", label: "Progresso", icon: LayoutDashboard }
    ]
  },
  {
    title: "Conexões",
    items: [
      { href: "/robo", label: "Robô de fotos", icon: Bot },
      { href: "/robo-layout", label: "Robô de layout (Nuvemshop)", icon: LayoutTemplate },
      { href: "/bling", label: "Bling", icon: Link2 },
      { href: "/olist", label: "Olist", icon: Cable }
    ]
  },
  {
    title: "Análises",
    items: [
      { href: "/pre-venda", label: "Pré-venda", icon: Presentation },
      { href: "/sourcing", label: "Análise de produtos", icon: Search },
      { href: "/assistente", label: "Assistente do projeto", icon: Bot },
      { href: "/oportunidades", label: "Oportunidades", icon: Search },
      { href: "/ranking", label: "Ranking", icon: BarChart3 },
      { href: "/precificacao", label: "Precificação", icon: Tags },
      { href: "/categorias", label: "Categorias", icon: Tags }
    ]
  },
  {
    title: "Administração",
    items: [
      { href: "/clientes", label: "Clientes", icon: Users }
    ]
  }
];
// Itens do rodapé (fora dos grupos): Como funciona + Configurações.
const footerNav: NavItem[] = [
  { href: "/criar-apps", label: "Criar apps (Bling/Olist)", icon: KeyRound },
  { href: "/ajuda", label: "Como funciona", icon: HelpCircle },
  { href: "/settings", label: "Configurações", icon: Settings }
];

// Menu por role. Esconder item NAO e seguranca: as paginas redirecionam e as
// APIs devolvem 403; isto so evita oferecer o que a conta nao pode usar.
export function navGroupsForRole(role?: string): NavGroup[] {
  return navGroups
    .map((group) => {
      if (role === "cliente" && group.title === "Análises") return null;
      const items = group.items.filter((item) => {
        if (item.href === "/assistente" && role !== "admin" && role !== "operador") return false;
        if (item.href === "/robo" && role === "cliente") return false;
        if (item.href === "/robo-layout" && role === "cliente") return false;
        if (item.href === "/codigo-barras" && role === "cliente") return false;
        if (item.href === "/oportunidades" && role === "cliente") return false;
        if (item.href === "/categorias" && !CATEGORY_REFERENCE_PHOTOS_ENABLED) return false;
        if (item.href === "/clientes" && role !== "admin") return false;
        return true;
      });
      return items.length ? { ...group, items } : null;
    })
    .filter((group): group is NavGroup => group !== null);
}

// Feedback de navegacao: useLinkStatus so funciona DENTRO de um <Link> e diz se
// a navegacao daquele link esta pendente. Sem isto o app ficava mudo entre o
// clique e a tela nova - o navegador segura a pagina antiga, parada, e o clique
// parecia nao ter pego.
function NavPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <Loader2 size={14} className="ml-auto animate-spin" aria-label="Carregando" />;
}

function SidebarContent({ role }: { role?: string }) {
  const groups = navGroupsForRole(role);
  const pathname = usePathname();

  const renderItem = (item: NavItem) => {
    const active = pathname === item.href || pathname.startsWith(item.href + "/");
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={false}
        className="focus-ring flex items-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-colors ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]"
        style={active
          ? { background: "var(--sidebar-item-active)", color: "var(--sidebar-accent)" }
          : { color: "var(--sidebar-text)" }
        }
      >
        <item.icon size={17} />
        {item.label}
        <NavPending />
        {active && <ChevronRight size={14} className="ml-auto" aria-hidden />}
      </Link>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Marca — logo preta no claro, branca no escuro (classes logo-* em globals.css) */}
      <div className="mb-8 px-4 pt-6">
        <button
          type="button"
          onClick={toggleNav}
          title="Recolher o menu"
          aria-label="Recolher o menu"
          className="focus-ring float-right hidden h-8 w-8 items-center justify-center rounded-control lg:inline-flex"
          style={{ color: "var(--sidebar-muted)" }}
        >
          <PanelLeft size={16} />
        </button>
        <img src="/logo-truth-preta.png" alt="Truth Commerce" className="logo-light h-10 w-auto" />
        <img src="/logo-truth-branca.png" alt="Truth Commerce" className="logo-dark h-10 w-auto" />
        <p className="mt-2 text-xs" style={{ color: "var(--sidebar-muted)" }}>AutomaTruth</p>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-3">
        {groups.map((group) => (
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
      <div className="border-t px-3 pb-4 pt-3" style={{ borderColor: "var(--line)" }}>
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
          <ThemeToggle tone="sidebar" className="ml-auto" />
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

// Recolher/abrir o menu: classe no <html> + localStorage, sem estado de React.
// Assim o menu ja nasce recolhido em toda tela (o script de app/layout.tsx le o
// localStorage antes da hidratacao) em vez de piscar aberto a cada navegacao.
export function toggleNav() {
  const off = document.documentElement.classList.toggle("nav-collapsed");
  try { localStorage.setItem("tc_nav", off ? "off" : "on"); } catch { /* modo anonimo */ }
}

// Botao de ABRIR o menu. So aparece quando o menu esta recolhido (classe
// `.nav-reopen`, CSS em globals.css) e mora SEMPRE dentro do cabecalho da tela -
// no Kicker das telas de lista, na barra de Anterior/Proximo na tela do produto.
// Antes era um botao flutuante no canto superior esquerdo, colado no breadcrumb:
// "ta muito ruim aqui... tem que ficar do lado de um titulo, nao algo solto"
// (dono, 2026-09-02). Recolher continua sendo pelo botao de dentro do menu.
export function NavReopenButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={toggleNav}
      title="Abrir o menu"
      aria-label="Abrir o menu"
      className={cn("nav-reopen focus-ring h-7 w-7 items-center justify-center rounded-control", className)}
      style={{ color: "var(--muted)" }}
    >
      <PanelLeft size={16} />
    </button>
  );
}

export function AppShell({ children, role }: { children: React.ReactNode; role?: string }) {
  const pathname = usePathname();
  const mobileNav = [...navGroupsForRole(role).flatMap((g) => g.items), ...footerNav];
  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      {/* Sidebar desktop */}
      <aside
        className="app-sidebar fixed inset-y-0 left-0 hidden w-56 border-r lg:block"
        style={{ background: "var(--sidebar-bg)", borderColor: "var(--line)" }}
      >
        <SidebarContent role={role} />
      </aside>

      {/* Mobile topbar */}
      <header
        className="sticky top-0 z-20 border-b px-4 py-3 lg:hidden"
        style={{ background: "var(--sidebar-bg)", borderColor: "var(--line)" }}
      >
        <div className="flex items-center gap-3">
          <img src="/logo-truth-preta.png" alt="Truth Commerce" className="logo-light h-7 w-auto shrink-0" />
          <img src="/logo-truth-branca.png" alt="Truth Commerce" className="logo-dark h-7 w-auto shrink-0" />
          {/* min-w-0 é obrigatório para o item flex aceitar encolher; sem isso o overflow-x-auto
              não tem efeito e as pills estouram a largura do header em vez de rolar internamente */}
          <div className="ml-auto flex min-w-0 gap-1 overflow-x-auto">
            {mobileNav.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  className="focus-ring shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium ![--tw-ring-color:var(--sidebar-accent)] ![--tw-ring-offset-color:var(--sidebar-bg)]"
                  style={active
                    ? { background: "var(--sidebar-item-active)", color: "var(--sidebar-accent)" }
                    : { color: "var(--sidebar-text)" }
                  }
                >
                  <span className="inline-flex items-center gap-1">
                    {item.label}
                    <NavPending />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      <div className="app-content lg:pl-56">
        <main className="p-4 lg:px-3 lg:py-2">{children}</main>
      </div>
      <ImageLightbox />
    </div>
  );
}
