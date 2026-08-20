#!/usr/bin/env node
// TRAVA DE SEGURANCA contra o incidente 2026-08-18 (banco de producao apagado
// por `prisma migrate dev` rodado com a URL de prod no .env local).
//
// Roda ANTES de qualquer comando destrutivo de banco (ver package.json:
// prisma:migrate, prisma:reset). Aborta se DATABASE_URL ou DIRECT_URL apontar
// para um banco protegido (producao).
//
// Refs protegidas: a ref do projeto Supabase de producao fica hardcoded aqui de
// proposito — trocar a senha nao muda a ref, entao a trava sobrevive a rotacao.
// Refs extras podem ser adicionadas via env PROTECTED_DB_REFS="ref1,ref2".
//
// Sem dependencias externas: precisa funcionar mesmo antes do npm install.

const fs = require("fs");
const path = require("path");

const PROTECTED_REFS = [
  "hdscprcplumxjfhbdnap", // Supabase producao AUTOMATRUTH
  ...(process.env.PROTECTED_DB_REFS || "").split(",").map((s) => s.trim()).filter(Boolean)
];

// Le o .env do jeito que o Prisma le (raiz do projeto), sem depender do dotenv.
function readEnvFile() {
  const envPath = path.join(__dirname, "..", ".env");
  const out = {};
  try {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/i);
      if (m) out[m[1]] = m[2];
    }
  } catch { /* sem .env: nada a checar alem do process.env */ }
  return out;
}

const fileEnv = readEnvFile();
const candidates = {
  "DATABASE_URL (ambiente)": process.env.DATABASE_URL,
  "DIRECT_URL (ambiente)": process.env.DIRECT_URL,
  "DATABASE_URL (.env)": fileEnv.DATABASE_URL,
  "DIRECT_URL (.env)": fileEnv.DIRECT_URL
};

const hits = Object.entries(candidates).filter(
  ([, url]) => url && PROTECTED_REFS.some((ref) => url.includes(ref))
);

if (hits.length > 0) {
  console.error("\n" + "!".repeat(72));
  console.error("!! BLOQUEADO: este comando mexeria no BANCO DE PRODUCAO.");
  console.error("!!");
  for (const [name] of hits) console.error(`!! ${name} aponta para um banco protegido.`);
  console.error("!!");
  console.error("!! O DATABASE_URL do seu .env deve ser SEMPRE um banco de DESENVOLVIMENTO");
  console.error("!! (docker local ou projeto Supabase de dev). Veja docs/AMBIENTE-DEV.md.");
  console.error("!! Producao so recebe migration via `prisma migrate deploy` no deploy.");
  console.error("!".repeat(72) + "\n");
  process.exit(1);
}

console.log("[db-guard] ok: nenhum banco protegido no alvo.");
