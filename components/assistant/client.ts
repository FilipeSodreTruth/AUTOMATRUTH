"use client";
export function assistantUrl(projectId: string, path: string) {
  return `/api/assistant${path}${path.includes("?") ? "&" : "?"}projectId=${encodeURIComponent(projectId)}`;
}
export async function assistantApi<T = any>(
  projectId: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(assistantUrl(projectId, path), {
    ...options,
    cache: "no-store",
  });
  let data: any;
  try {
    data = await response.json();
  } catch {
    throw Error("Não foi possível concluir a operação.");
  }
  if (!response.ok) {
    const safe: Record<number, string> = {
      400: "Confira os dados informados.",
      401: "Sessão expirada. Entre novamente.",
      403: "Acesso ao projeto indisponível.",
      404: "Registro não encontrado.",
      409: "Há uma operação pendente. Atualize ou retome a consulta.",
      413: "Arquivo acima do limite de 5 MB.",
    };
    throw Error(
      safe[response.status] ?? "Não foi possível concluir a operação.",
    );
  }
  return data as T;
}
