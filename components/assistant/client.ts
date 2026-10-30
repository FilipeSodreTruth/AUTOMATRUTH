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
    const quota:Record<string,string>={ASSISTANT_DAILY_MESSAGES:"Seu limite diário de mensagens foi atingido. Ele renova à meia-noite de Brasília.",ASSISTANT_DAILY_COST:"O limite diário de custo deste projeto foi atingido. Fale com o administrador.",ASSISTANT_RATE_LIMIT:"Aguarde alguns segundos antes de enviar outra pergunta.",ASSISTANT_BUSY:"Há consultas em andamento. Aguarde alguns instantes.",ASSISTANT_PAUSED:"O assistente deste projeto está pausado pelo administrador.",ASSISTANT_TURN_LIMIT:"O limite de custo desta consulta foi atingido. Refine a pergunta para continuar."};
    if(response.status===429 && typeof data?.code==="string" && quota[data.code])throw Error(quota[data.code]);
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
