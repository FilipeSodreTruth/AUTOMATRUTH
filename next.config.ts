import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
