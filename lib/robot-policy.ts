// Requisitos da conta corporativa usada pelo robo local de imagens.
// O cliente tambem os valida antes de processar a fila; o middleware valida os
// mesmos valores em todas as rotas que podem consumir ou alterar a fila.
export const ROBOT_REQUIRED_CODEX_EMAIL = "contas.truthcommerce@gmail.com";
export const ROBOT_REQUIRED_CODEX_MODEL = "gpt-6-luna";

export const ROBOT_IMAGE_RUNTIME_PATHS = new Set([
  "/api/images/pending",
  "/api/images/upload",
  "/api/images/claim",
  "/api/images/art-direction",
  "/api/images/style-brief",
  "/api/images/report-block",
]);

export function robotRuntimeEligibilityError(headers: Headers): string | null {
  const email = (headers.get("x-automatruth-codex-account") || "").trim().toLowerCase();
  const model = (headers.get("x-automatruth-codex-model") || "").trim().toLowerCase();
  if (email !== ROBOT_REQUIRED_CODEX_EMAIL || model !== ROBOT_REQUIRED_CODEX_MODEL) {
    return `O robô de imagens exige a conta Codex ${ROBOT_REQUIRED_CODEX_EMAIL} e o modelo ${ROBOT_REQUIRED_CODEX_MODEL}. Atualize ou baixe o robô novamente.`;
  }
  return null;
}
