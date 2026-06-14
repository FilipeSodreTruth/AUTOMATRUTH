#!/usr/bin/env node
// Cria o bucket do Supabase Storage onde as imagens geradas pela IA serao
// guardadas. Idempotente: rodar de novo nao quebra se ja existir.
//
// Pre-requisitos no .env (ou no ambiente):
//   SUPABASE_URL=https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service role secret>   (Settings > API no painel)
//
// Uso (Node 20.6+ carrega o .env sozinho):
//   node --env-file=.env scripts/setup-storage-bucket.mjs
//
// Sem --env-file, exporte as duas variaveis antes de rodar.

const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "product-images";
const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!url || !key) {
  console.error("ERRO: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (use --env-file=.env).");
  process.exit(1);
}

const res = await fetch(`${url}/storage/v1/bucket`, {
  method: "POST",
  headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true })
});

if (res.status === 200 || res.status === 201) {
  console.log(`✔ Bucket "${BUCKET}" criado (publico).`);
} else {
  const text = await res.text();
  if (res.status === 409 || /already exists/i.test(text)) {
    console.log(`✔ Bucket "${BUCKET}" ja existe - nada a fazer.`);
  } else {
    console.error(`✗ Falha ao criar bucket (${res.status}): ${text}`);
    process.exit(2);
  }
}

console.log(`URL publica base: ${url}/storage/v1/object/public/${BUCKET}/...`);
