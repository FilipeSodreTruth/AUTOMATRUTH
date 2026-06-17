import { meliFetch } from "@/lib/meli-client";
import { prisma } from "@/lib/prisma";

type LookupRequest = { method?: string; url: string; query?: Record<string, string | number | boolean | null | undefined> } | null;
type LookupBundle = { requests?: Record<string, LookupRequest>; [key: string]: unknown };

// O app esta conectado ao ML (tem credencial propria com refresh)?
async function isMlConnected() {
  const credential = await prisma.mlCredential.findUnique({ where: { id: "default" } });
  return Boolean(credential?.refreshToken);
}

// Executa o conjunto de chamadas montado por buildMlLookupRequest e devolve um
// objeto com as MESMAS chaves (categoryDiscovery, productByGtin, productByName,
// productByLink, itemByLink, itemDescriptionByLink) no formato { ok, status, body }
// que resolveMlLookupToImportPayload entende.
//
// HIBRIDO (transicao pra fora do n8n): se o app tiver OAuth do ML conectado, faz
// o lookup DIRETO via meliFetch (sem n8n). Senao, cai no webhook do n8n - que ate
// hoje carrega as credenciais do ML. Assim nao ha regressao: no instante em que o
// ML for conectado no app (/api/ml/oauth/start), o n8n deixa de ser usado.
// Nenhuma chamada direta usa /sites/MLB/search (que da 403).
export async function executeMlLookup(lookupRequest: LookupBundle) {
  if (await isMlConnected()) {
    return runViaMeliFetch(lookupRequest);
  }
  return runViaN8n(lookupRequest);
}

async function runViaMeliFetch(lookupRequest: LookupBundle) {
  const requests = lookupRequest.requests || {};
  const entries = Object.entries(requests).filter(
    (entry): entry is [string, NonNullable<LookupRequest>] => Boolean(entry[1] && entry[1]!.url)
  );

  const results = await Promise.all(
    entries.map(async ([key, req]) => {
      const response = await meliFetch(req.url, { query: req.query });
      return [key, response] as const;
    })
  );

  return Object.fromEntries(results) as Record<string, unknown>;
}

async function runViaN8n(lookupRequest: LookupBundle): Promise<Record<string, unknown>> {
  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  const url = setting.mlLookupWebhookUrl || process.env.N8N_WEBHOOK_ML_LOOKUP_URL;
  if (!url) {
    // Sem ML conectado e sem n8n: nao ha como buscar. Devolve vazio (o import
    // ainda e criado, so sem candidatos) em vez de derrubar a importacao inteira.
    return {};
  }
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(lookupRequest)
  });
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
