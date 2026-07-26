FROM node:20-bookworm-slim AS builder
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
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
# Aplica migrations antes de subir. O pooler do Supabase pode recusar uma
# conexao durante restart/rollout; retentamos para nao derrubar o app por uma
# falha transitória, sem iniciar com schema pendente.
CMD ["sh", "-c", "case \"$DIRECT_URL\" in *sslmode=*) ;; *\\?*) DIRECT_URL=\"${DIRECT_URL}&sslmode=require\" ;; *) DIRECT_URL=\"${DIRECT_URL}?sslmode=require\" ;; esac; export DIRECT_URL; attempt=1; until npx prisma migrate deploy; do if [ \"$attempt\" -ge 6 ]; then exit 1; fi; attempt=$((attempt + 1)); sleep 10; done; exec npm run start"]
