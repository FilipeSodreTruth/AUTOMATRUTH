// Sonda DEFINITIVA da conexao Olist (roda contra producao, precisa DATABASE_URL):
// 1) forca um refresh do token AGORA (usa clientId/secret salvos no projeto -
//    se o secret novo do Tiny nao foi colado no app, isso falha com invalid_client);
// 2) decodifica o JWT do access token e mostra O QUE o Tiny carimbou (app "azp",
//    escopo e roles/permissoes) - sem imprimir o token em si;
// 3) GET /marcas (leitura) e POST /marcas {nome:"Capte"} (escrita REAL, a marca
//    e necessaria de qualquer jeito), imprimindo status + headers + corpo.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { getOlistAccessToken, refreshOlistTokens } from "../lib/olist-client";

const API = "https://api.tiny.com.br/public-api/v3";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const pad = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return JSON.parse(Buffer.from(pad, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

async function call(method: string, path: string, token: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  console.log(`\n${method} ${path} -> HTTP ${res.status}`);
  console.log(`  headers: ${JSON.stringify(Object.fromEntries(res.headers.entries())).slice(0, 600)}`);
  console.log(`  corpo: ${text ? text.slice(0, 400) : "(vazio)"}`);
  return res.status;
}

async function main() {
  const app = await prisma.projectOlistApp.findFirst({
    where: { accessToken: { not: null } },
    include: { project: { select: { id: true, name: true } } },
    orderBy: { updatedAt: "desc" }
  });
  if (!app?.project) {
    console.log("Nenhum projeto com Olist conectado.");
    return;
  }
  console.log(`Projeto: ${app.project.name}`);
  console.log(`clientId em uso (10 chars): ${String(app.clientId ?? "").slice(0, 10)}...`);
  console.log(`tokens salvos em: ${app.updatedAt.toISOString()}`);

  console.log("\n[1] Forcando refresh do token com o clientId/secret salvos no projeto...");
  const refreshed = await refreshOlistTokens(app.project.id);
  if (!refreshed.ok) {
    console.log(`  FALHOU: ${refreshed.error}`);
    console.log("  => Se o erro citar invalid_client/unauthorized: o SECRET NOVO do Tiny nao foi colado no AUTOMATRUTH. Cole na aba Olist do projeto e reconecte.");
    return;
  }
  console.log("  ok - token novo emitido AGORA (ja com as permissoes atuais do app).");

  const token = await getOlistAccessToken(app.project.id);
  const claims = decodeJwtPayload(token);
  if (claims) {
    const show = ["azp", "scope", "realm_access", "resource_access", "exp", "iat", "auth_time", "preferred_username", "email"] as const;
    console.log("\n[2] Carimbo do token (claims relevantes):");
    for (const k of show) {
      if (claims[k] !== undefined) console.log(`  ${k}: ${JSON.stringify(claims[k]).slice(0, 300)}`);
    }
  } else {
    console.log("\n[2] Access token nao e JWT decodificavel (opaco).");
  }

  console.log("\n[3] Probes contra a API:");
  await call("GET", "/marcas?limit=1", token);
  await call("POST", "/marcas", token, { nome: "Capte" });

  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
