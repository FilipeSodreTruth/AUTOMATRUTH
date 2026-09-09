-- Consumo do agente de layout Nuvemshop, enviado por cada maquina que faz layout.
-- Snapshot por (maquina, semana da assinatura, loja): a maquina reenvia a mesma
-- semana todo dia ate ela fechar, e o upsert substitui em vez de somar.
--
-- Tokens em DOUBLE PRECISION, nao INTEGER: o int4 do Postgres tem teto de 2,1 bi
-- e uma unica maquina ja acumulou 2,5 bi de tokens no historico. Float64 e exato
-- para inteiro ate 2^53.
--
-- NOTA: o prisma migrate gerou junto um DROP INDEX de
-- "ProductImage_status_approvedAt_idx" e um DROP/CREATE de
-- "AiGeneration_productReviewId_createdAt_idx". Ambos foram REMOVIDOS a mao daqui:
-- sao drift entre o schema.prisma e o banco (indices criados direto em producao),
-- nada a ver com esta feature, e o DROP do primeiro derrubaria um indice de
-- performance sem recriar. Resolver esse drift e trabalho separado.

-- CreateTable
CREATE TABLE "CodexLayoutSpend" (
    "id" TEXT NOT NULL,
    "maquina" TEXT NOT NULL,
    "usuario" TEXT,
    "conta" TEXT,
    "loja" TEXT NOT NULL,
    "semanaInicio" TIMESTAMP(3) NOT NULL,
    "semanaResetaEm" TIMESTAMP(3) NOT NULL,
    "usadoPercent" DOUBLE PRECISION,
    "janelaEstimada" BOOLEAN NOT NULL DEFAULT false,
    "tokensTotal" DOUBLE PRECISION NOT NULL,
    "tokensEntrada" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tokensSaida" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tokensCache" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sessoes" INTEGER NOT NULL DEFAULT 0,
    "turnos" INTEGER NOT NULL DEFAULT 0,
    "inchadas" INTEGER NOT NULL DEFAULT 0,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodexLayoutSpend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CodexLayoutSpend_semanaInicio_idx" ON "CodexLayoutSpend"("semanaInicio");

-- CreateIndex
CREATE INDEX "CodexLayoutSpend_conta_semanaInicio_idx" ON "CodexLayoutSpend"("conta", "semanaInicio");

-- CreateIndex
CREATE UNIQUE INDEX "CodexLayoutSpend_maquina_semanaInicio_loja_key" ON "CodexLayoutSpend"("maquina", "semanaInicio", "loja");
