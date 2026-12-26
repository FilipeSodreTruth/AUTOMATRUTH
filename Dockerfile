FROM node:20-bookworm-slim AS deps
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
# O prepare só usa este script. O build gera o cliente com o schema atual.
COPY scripts/setup-githooks.cjs ./scripts/
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=true npm ci

FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Gerar cliente e compilar não exige acesso ao banco de produção.
RUN DATABASE_URL=postgresql://ci:ci@localhost:5432/ci DIRECT_URL=postgresql://ci:ci@localhost:5432/ci npm run build

FROM node:20-bookworm-slim AS runner
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Leituras dinâmicas do app e pacotes ZIP dos operadores.
COPY --from=builder /app/assets ./assets
COPY --from=builder /app/scripts ./scripts
EXPOSE 3000
# Permite que Docker/EasyPanel verifique o processo sem login e sem banco.
#
# timeout=30s (era 10s): /api/health nao toca banco nem sessao, entao ela so
# demora quando o EVENT LOOP esta ocupado. Abrir a lista com centenas de
# miniaturas enfileirava resizes no otimizador de imagem, a health nao respondia
# em 10s, levava 3 strikes e o container era REINICIADO - o que apagava o cache
# de imagem e fazia a proxima abertura repetir tudo. Ciclo que se alimentava
# sozinho (producao, 2026-09-01).
#
# Nao afrouxa a deteccao de container morto: processo caido recusa a conexao na
# hora, nao consome o timeout. O que muda e so parar de confundir "ocupado" com
# "morto". A causa foi tratada no lazy loading das miniaturas; isto e a trava pra
# lentidao nunca mais virar crash loop.
HEALTHCHECK --interval=30s --timeout=30s --start-period=60s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# O servidor web não executa migrations no boot: em um rollout, uma oscilação
# do pooler não pode derrubar todas as réplicas mesmo quando o schema já está
# atualizado. Execute `npx prisma migrate deploy` uma vez, como job controlado,
# antes de implantar migrations futuras.
CMD ["node", "server.js"]
