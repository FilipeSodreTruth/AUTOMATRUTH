import type { Metadata } from "next";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { THEME_COOKIE } from "@/lib/theme";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "AutomaTruth",
  description: "Plataforma de curadoria, precificacao, geracao de imagens e cadastro de produtos para marketplaces (Bling e Olist)."
};

// Aplica o tema salvo ANTES da hidratacao (evita flash). Padrao: escuro.
const themeScript = `(function(){try{var t=document.cookie.match(/(?:^|; )tc_theme=([^;]+)/);t=t?t[1]:(localStorage.getItem('tc_theme')||'dark');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // SSR autoritativo: aplica o tema do cookie (semeado da conta no login) direto
  // no <html>. O script anti-flash abaixo segue cobrindo o fallback de localStorage.
  const themeCookie = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = themeCookie === "light" ? "light" : "dark";
  return (
    <html lang="pt-BR" data-theme={theme} className={`${dmSans.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
