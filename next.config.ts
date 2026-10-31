import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: process.cwd(),
  // Image uploads: 20 MiB/file, 24 MiB/route body, with multipart headroom here.
  // Next 15 otherwise clones only 10 MiB and truncates the route's request body.
  experimental: { middlewareClientMaxBodySize: '25mb' },
  // satori/resvg/sharp tem binario NATIVO (.node). Antes so o worker de imagens
  // os usava (fora do webpack), mas a tabela de medidas do conjunto roupa e
  // desenhada dentro de uma rota do Next - sem isto o build quebra com
  // "Module parse failed: Unexpected character" no .node do resvg.
  serverExternalPackages: ["@resvg/resvg-js", "satori", "sharp"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" }
    ],
    // As miniaturas passam por /_next/image (ver lib/image-thumb.ts). O TTL do
    // otimizador segue o cache da ORIGEM, e as artes antigas do Storage foram
    // gravadas antes do `cache-control` do uploadObject - sem este piso o Next
    // re-baixaria e re-encodaria os 1,5 MB de cada uma a cada 60s (o padrao).
    minimumCacheTTL: 31536000
  }
};

export default nextConfig;
