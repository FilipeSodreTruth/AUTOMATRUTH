import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O `next build` roda typecheck e lint do projeto inteiro DEPOIS de compilar,
  // e esse e o passo mais pesado de memoria. No VPS do EasyPanel, com o site, o
  // image-worker e o olist-cron no mesmo host, o deploy de 2026-08-28 morreu ali:
  // compilou em 104s e o processo foi morto ("Killed") em "Linting and checking
  // validity of types".
  //
  // Desligar aqui NAO remove a verificacao: `tsc --noEmit` e o lint rodam no CI
  // a cada PR, e a branch main exige CI verde pra mergear - o portao continua
  // existindo, so nao roda duas vezes, sendo a segunda dentro de um container
  // sem memoria pra isso.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  // satori/resvg/sharp tem binario NATIVO (.node). Antes so o worker de imagens
  // os usava (fora do webpack), mas a tabela de medidas do conjunto roupa e
  // desenhada dentro de uma rota do Next - sem isto o build quebra com
  // "Module parse failed: Unexpected character" no .node do resvg.
  serverExternalPackages: ["@resvg/resvg-js", "satori", "sharp"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" }
    ]
  }
};

export default nextConfig;
