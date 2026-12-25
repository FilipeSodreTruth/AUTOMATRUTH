// Erros do robô de fotos (PC do operador) enviados ao app. Antes de 2026-12-02
// a falha só aparecia no terminal do operador e o servidor recebia apenas a
// liberação da foto, sem motivo: diagnosticar o HTTP 400 do Windows dependia de
// print. Aqui ficam a limpeza (nunca guardar token/segredo/e-mail no texto) e a
// classificação em linguagem simples, usadas pela rota e pela tela de uso.

export const ROBOT_ERROR_LOG_TYPE = "robot_error";

export type RobotErrorKind =
  | "codex_desatualizado"
  | "modelo_indisponivel"
  | "login_codex"
  | "codex_nao_encontrado"
  | "rede"
  | "upload"
  | "politica_conteudo"
  | "sem_png"
  | "outro";

export const ROBOT_ERROR_KIND_LABEL: Record<RobotErrorKind, string> = {
  codex_desatualizado: "Codex desatualizado no PC",
  modelo_indisponivel: "Conta sem acesso ao modelo",
  login_codex: "Login do Codex expirado/revogado",
  codex_nao_encontrado: "Codex não encontrado no PC",
  rede: "Falha de rede",
  upload: "Falha ao enviar a foto",
  politica_conteudo: "Recusada por política de conteúdo",
  sem_png: "Codex não gerou a imagem",
  outro: "Outro erro",
};

const MAX_TEXTO = 1500;

// Remove o que nunca pode ir para o banco: JWT (id/access token, token do robô),
// chaves sk-..., Bearer, refresh tokens em JSON e e-mails no texto livre.
export function sanitizeRobotErrorText(texto: unknown): string {
  let s = typeof texto === "string" ? texto : String(texto ?? "");
  s = s
    .replace(/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?/g, "[token]")
    .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "[chave]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [token]")
    .replace(/("(?:access_token|refresh_token|id_token|api_key|token)"\s*:\s*)"[^"]*"/gi, '$1"[token]"')
    .replace(/([?&]token=)[^&\s"']+/gi, "$1[token]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
  // Mantém o FIM: o motivo real costuma vir depois do cabeçalho do Codex.
  s = s.trim();
  return s.length > MAX_TEXTO ? "…" + s.slice(-MAX_TEXTO) : s;
}

export function classifyRobotError(texto: string, fase?: string): RobotErrorKind {
  const t = texto || "";
  if (/Codex usado pelo rob[oô] est[aá] desatualizado/i.test(t)) return "codex_desatualizado";
  if (/model_not_in_accessible_catalog|model_not_found|n[aã]o tem acesso ao modelo/i.test(t)) return "modelo_indisponivel";
  if (/token_revoked|refresh[ _]token|revogad|expirou|401 Unauthorized|codex login|not logged in/i.test(t)) return "login_codex";
  if (/ENOENT|nao achei o executavel|n[aã]o encontrado.*codex/i.test(t)) return "codex_nao_encontrado";
  if (/politica de conteudo|pol[ií]tica de conte[uú]do|content[\s_-]?policy|safety/i.test(t)) return "politica_conteudo";
  if (fase === "upload") return "upload";
  if (/fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(t)) return "rede";
  if (/nenhum PNG novo|PNGs novos|session id/i.test(t)) return "sem_png";
  return "outro";
}

// Extrai o essencial de um erro HTTP do Codex ("status 400", code/subreason).
export function extractCodexErrorFacts(texto: string) {
  const status = /(?:HTTP|status)\s*:?\s*(\d{3})/i.exec(texto)?.[1] ?? null;
  const code = /"code"\s*:\s*"([a-z0-9_.-]{2,80})"/i.exec(texto)?.[1] ?? null;
  const subreason = /"subreason"\s*:\s*"([a-z0-9_.-]{2,80})"/i.exec(texto)?.[1] ?? null;
  return { httpStatus: status ? Number(status) : null, code, subreason };
}

const curto = (v: unknown, max = 120) =>
  typeof v === "string" && v.trim() ? sanitizeRobotErrorText(v).slice(0, max) : null;

// Corpo enviado pelo robô -> dados limpos para gravar.
export function parseRobotErrorBody(body: any) {
  const fase = ["geracao", "upload", "claim", "inicio", "outro"].includes(body?.fase) ? String(body.fase) : "outro";
  const texto = sanitizeRobotErrorText(body?.error);
  const conta = typeof body?.codexAccountEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.codexAccountEmail.trim())
    ? body.codexAccountEmail.trim().toLowerCase()
    : null;
  return {
    productId: typeof body?.productId === "string" && body.productId.trim() ? body.productId.trim().slice(0, 40) : null,
    slot: curto(body?.slot, 40),
    fase,
    texto,
    kind: classifyRobotError(texto, fase),
    ...extractCodexErrorFacts(texto),
    contexto: {
      modelo: curto(body?.model, 60),
      codexVersao: curto(body?.codexVersion, 60),
      sistema: curto(body?.platform, 60),
      perfil: curto(body?.profileMode, 20),
      robo: curto(body?.robotVersion, 40),
      codexConta: conta,
    },
  };
}
