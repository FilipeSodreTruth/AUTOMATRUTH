// Cliente minimo do Supabase Storage usando apenas fetch (sem SDK), no mesmo
// estilo dos clients meli/bling. Usado para guardar objetos gerados pela app.
//
// Envs necessarias (server-side, NUNCA expor no client):
//   SUPABASE_URL=https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service role secret>
//   SUPABASE_OPPORTUNITY_STORAGE_BUCKET=opportunity-catalogs (opcional)

export const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "product-images";
export const OPPORTUNITY_STORAGE_BUCKET = process.env.SUPABASE_OPPORTUNITY_STORAGE_BUCKET || "opportunity-catalogs";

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

async function ensurePrivateBucket(bucket: string): Promise<void> {
  const { url, key } = config();
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const create = await fetch(`${url}/storage/v1/bucket`, {
    method: "POST",
    headers,
    body: JSON.stringify({ id: bucket, name: bucket, public: false })
  });
  if (create.status === 200 || create.status === 201) return;

  const text = await create.text();
  if (create.status !== 409 && !/already exists/i.test(text)) {
    throw new Error(`Falha ao criar bucket privado "${bucket}" (${create.status}): ${text}`);
  }

  // Um bucket preexistente pode ter sido criado como publico. Reaplica a
  // configuracao privada antes de permitir qualquer upload de catalogo.
  const update = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ public: false })
  });
  if (!update.ok) {
    throw new Error(`Falha ao tornar bucket "${bucket}" privado (${update.status}): ${await update.text()}`);
  }
}

// Upload privado: retorna somente o caminho opaco. Nunca constroi URL publica.
export async function uploadPrivateObject(
  bucket: string,
  path: string,
  bytes: Uint8Array,
  contentType: string
): Promise<{ path: string }> {
  await ensurePrivateBucket(bucket);
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURI(path)}`, {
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
    throw new Error(`Upload privado no Storage falhou (${res.status}): ${await res.text()}`);
  }
  return { path };
}

export async function downloadPrivateObject(
  bucket: string,
  path: string
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const { url, key } = config();
  const res = await fetch(
    `${url}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodeURI(path)}`,
    {
      method: "GET",
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    }
  );
  if (!res.ok) {
    throw new Error(`Download privado falhou (${res.status}).`);
  }
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get("content-type") || "application/octet-stream"
  };
}

// Remocao observavel para fluxos que precisam saber se a compensacao falhou.
export async function deleteObject(path: string, bucket = STORAGE_BUCKET): Promise<void> {
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURI(path)}`, {
    method: "DELETE",
    headers: { apikey: key, Authorization: `Bearer ${key}` }
  });
  if (!res.ok) {
    throw new Error(`Delete no Storage falhou (${res.status}): ${await res.text()}`);
  }
}

// Remove um arquivo do bucket. Best-effort: nunca lanca (usado para limpar o
// arquivo da extensao antiga quando um re-upload troca png<->jpg).
export async function deleteImage(path: string): Promise<void> {
  try {
    await deleteObject(path, STORAGE_BUCKET);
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
