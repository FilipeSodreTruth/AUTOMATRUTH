// Cliente minimo do Supabase Storage usando apenas fetch (sem SDK), no mesmo
// estilo dos clients meli/bling. Usado para guardar objetos gerados pela app.
//
// Envs necessarias (server-side, NUNCA expor no client):
//   SUPABASE_URL=https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service role secret>

export const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "product-images";

function config() {
  const raw = (process.env.SUPABASE_URL || "").trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!raw || !key) {
    throw new Error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente.");
  }
  // Usa so a ORIGEM (https://<ref>.supabase.co): se colarem a URL com /rest/v1 ou
  // outro caminho, o Storage bateria no endpoint errado (PostgREST -> PGRST125).
  let url: string;
  try {
    url = new URL(raw).origin;
  } catch {
    url = raw.replace(/\/+$/, "");
  }
  return { url, key };
}

// URL publica de um arquivo (o bucket precisa ser publico).
export function publicUrl(path: string) {
  const { url } = config();
  return `${url}/storage/v1/object/public/${STORAGE_BUCKET}/${encodeURI(path)}`;
}

// Sobe (ou sobrescreve) um arquivo no bucket e devolve a URL publica.
export async function uploadObject(path: string, bytes: Uint8Array, contentType: string) {
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/${STORAGE_BUCKET}/${encodeURI(path)}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": contentType,
      "x-upsert": "true"
    },
    body: bytes as unknown as BodyInit
  });
  if (!res.ok) {
    throw new Error(`Upload no Storage falhou (${res.status}): ${await res.text()}`);
  }
  return { path, publicUrl: publicUrl(path) };
}

export async function uploadImage(path: string, bytes: Uint8Array, contentType = "image/png") {
  return uploadObject(path, bytes, contentType);
}

// Remove um arquivo do bucket. Best-effort: nunca lanca (usado para limpar o
// arquivo da extensao antiga quando um re-upload troca png<->jpg).
export async function deleteImage(path: string): Promise<void> {
  try {
    const { url, key } = config();
    await fetch(`${url}/storage/v1/object/${STORAGE_BUCKET}/${encodeURI(path)}`, {
      method: "DELETE",
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
  } catch {
    // silencioso de proposito
  }
}

// Cria o bucket (publico) se ainda nao existir. Idempotente.
export async function ensureBucket() {
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/bucket`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id: STORAGE_BUCKET, name: STORAGE_BUCKET, public: true })
  });
  if (res.status === 200 || res.status === 201) return { created: true, existed: false };
  const text = await res.text();
  if (res.status === 409 || /already exists/i.test(text)) return { created: false, existed: true };
  throw new Error(`Falha ao criar bucket "${STORAGE_BUCKET}" (${res.status}): ${text}`);
}
