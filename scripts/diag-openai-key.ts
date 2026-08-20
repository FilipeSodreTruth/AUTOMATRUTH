#!/usr/bin/env tsx
// Diagnostica UMA chave OpenAI: mostra a organizacao/projeto a que ela pertence
// e o erro CRU numa geracao de teste. Serve para descobrir por que aparece
// "Billing hard limit" mesmo com saldo — quase sempre a chave e de OUTRA conta/
// projeto, ou o limite do PROJETO dela (chaves sk-proj-...) esta batido.
//
// A chave NAO fica salva; passe pela env so nesta execucao (PowerShell):
//   $env:OPENAI_TEST_KEY="<valor de TEAM_3_KEY, copiado do EasyPanel>"
//   npx tsx scripts/diag-openai-key.ts
// Opcoes: --model gpt-image-1-mini  --quality low
//
// Custo: se a chave estiver OK, gera 1 imagem barata (~1 centavo). Se estiver
// bloqueada (hard limit), a chamada falha e nao custa nada.

import "./_prod-env";
function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

async function main() {
  const key = (process.env.OPENAI_TEST_KEY || "").trim();
  if (!key) {
    console.error('Defina a chave: $env:OPENAI_TEST_KEY="<valor de TEAM_3_KEY>"');
    process.exitCode = 1;
    return;
  }

  const baseUrl = (process.env.OPENAI_BILLING_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = arg("model", "gpt-image-1-mini")!;
  const quality = arg("quality", "low")!;

  console.log("Chave (mascarada):", key.slice(0, 10) + "..." + key.slice(-4));
  console.log("Tipo:", key.startsWith("sk-proj-")
    ? "chave de PROJETO (o limite pode estar NO PROJETO, nao so na conta)"
    : "chave de organizacao");
  console.log(`Testando geracao (${model}, ${quality})...\n`);

  const res = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, prompt: "a simple red circle on a white background", size: "1024x1024", quality, n: 1 }),
  });

  console.log("HTTP status:", res.status);
  console.log("Organizacao (header):", res.headers.get("openai-organization") || "(nao informado)");
  console.log("Projeto (header):", res.headers.get("openai-project") || "(nao informado)");

  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.log("\n>>> ERRO da OpenAI para ESTA chave:");
    console.log(JSON.stringify(body?.error || body, null, 2));
    console.log("\nLeitura:");
    console.log("- 'billing_hard_limit_reached' / 'Billing hard limit' -> limite batido NESTA conta/projeto.");
    console.log("  Confira a organizacao/projeto acima: e a mesma conta onde voce colocou saldo?");
    console.log("  Se for chave sk-proj-: aumente o limite DO PROJETO (Settings > [projeto] > Limits).");
    console.log("- 'insufficient_quota' -> conta sem creditos (o saldo esta em outra conta).");
    return;
  }
  console.log("\n>>> OK: esta chave GEROU a imagem normalmente.");
  console.log("Entao o bloqueio ja saiu — rode o requeue e o worker deve gerar. Se ainda falha no");
  console.log("worker, confirme que a env TEAM_3_KEY no EasyPanel tem exatamente este mesmo valor.");
}

main().catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; });
