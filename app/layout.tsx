import type { Metadata } from "next";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "AutomaTruth",
  description: "Plataforma de curadoria, precificacao, geracao de imagens e cadastro de produtos para marketplaces (Bling e Olist)."
};

// Aplica o tema salvo ANTES da hidratacao (evita flash). Padrao: escuro.
const themeScript = `(function(){try{var t=document.cookie.match(/(?:^|; )tc_theme=([^;]+)/);t=t?t[1]:(localStorage.getItem('tc_theme')||'dark');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${dmSans.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
