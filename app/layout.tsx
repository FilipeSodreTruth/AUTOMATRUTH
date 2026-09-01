import type { Metadata } from "next";
import { Instrument_Serif, Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { THEME_COOKIE } from "@/lib/theme";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif"
});

export const metadata: Metadata = {
  title: "AutomaTruth",
  description: "Plataforma de curadoria, precificacao, geracao de imagens e cadastro de produtos para marketplaces (Bling e Olist)."
};

// Aplica o tema salvo ANTES da hidratacao (evita flash). Padrao: escuro.
// Aproveita a mesma passada pra restaurar o menu lateral recolhido (classe no
// <html>, lida do localStorage) - sem isso o menu apareceria e sumiria a cada
// troca de tela. Quem recolhe/abre e o botao em components/AppShell.tsx.
const themeScript = `(function(){try{var t=document.cookie.match(/(?:^|; )tc_theme=([^;]+)/);t=t?t[1]:(localStorage.getItem('tc_theme')||'dark');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}try{if(localStorage.getItem('tc_nav')==='off')document.documentElement.classList.add('nav-collapsed');}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // SSR autoritativo: aplica o tema do cookie (semeado da conta no login) direto
  // no <html>. O script anti-flash abaixo segue cobrindo o fallback de localStorage.
  const themeCookie = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = themeCookie === "light" ? "light" : "dark";
  return (
    <html lang="pt-BR" data-theme={theme} className={`${inter.variable} ${instrumentSerif.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      {/* suppressHydrationWarning tambem no body: extensoes de navegador (ColorZilla,
          Grammarly e afins) injetam atributos como cz-shortcut-listen no <body> antes
          do React hidratar, e isso vira erro de hydration em toda pagina do app. */}
      <body suppressHydrationWarning>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
