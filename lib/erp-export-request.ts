// Limita tambem a leitura do JSON: receber os headers nao garante que o corpo
// chegou. Nunca repete um envio cujo resultado pode ter sido aplicado no ERP.
export async function requestErpExport(
  endpoint: string,
  init: RequestInit = {},
  timeoutMs = 180_000
): Promise<{ response: Response; data: Record<string, any> }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Tempo limite para confirmar a resposta do ERP. Confira o produto no ERP antes de reenviar."));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(endpoint, { ...init, signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (typeof data?.ok !== "boolean" || response.status >= 500 || response.status === 408) {
          throw new Error("Resposta sem confirmação. Confira no ERP antes de reenviar.");
        }
        return { response, data };
      })(),
      timeout
    ]);
  } finally {
    clearTimeout(timer);
  }
}
