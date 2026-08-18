FROM node:20-bookworm-slim AS builder
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY scripts ./scripts
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:20-bookworm-slim AS runner
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=builder /app ./
EXPOSE 3000
# Permite que Docker/EasyPanel verifique o processo sem login e sem banco.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# O servidor web não executa migrations no boot: em um rollout, uma oscilação
# do pooler não pode derrubar todas as réplicas mesmo quando o schema já está
# atualizado. Execute `npx prisma migrate deploy` uma vez, como job controlado,
# antes de implantar migrations futuras.
CMD ["./node_modules/.bin/next", "start", "-p", "3000"]
