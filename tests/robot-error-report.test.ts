import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyRobotError, extractCodexErrorFacts, parseRobotErrorBody, sanitizeRobotErrorText } from "@/lib/robot-error-report";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { codexErrorLines } from "../scripts/codex-image-lib.mjs";

const { verifyToken, findUnique, count, create } = vi.hoisted(() => ({
  verifyToken: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/auth-token", () => ({ verifyToken }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findUnique }, webhookLog: { count, create } } }));
import { POST } from "@/app/api/images/robot-error/route";

// Texto real (anonimizado) do print do operador no Windows, 2026-11-30.
const ERRO_400 = 'ERROR: unexpected status 400 Bad Request: {"error":{"code":"model_not_found","subreason":"model_not_in_accessible_catalog","message":"The model gpt-6.1-terra is not available"}}';

describe("limpeza do texto do erro", () => {
  it("remove JWT, chave sk-, Bearer, token na URL e e-mails", () => {
    const sujo = 'falhou para fulano@empresa.com Bearer abc.def.ghi https://x/api?token=eyJhbGciOi.eyJzdWIiOi.assin sk-proj-12345678 {"refresh_token":"rt_segredo"} eyJzY29wZSI6.eyJleHAiOjE4.KF_Rs';
    const limpo = sanitizeRobotErrorText(sujo);
    expect(limpo).not.toMatch(/fulano@|abc\.def|eyJ|sk-proj|rt_segredo/);
    expect(limpo).toContain("[email]");
    expect(limpo).toContain("[token]");
  });

  it("guarda o FIM quando o texto é longo (é onde fica o motivo)", () => {
    const limpo = sanitizeRobotErrorText("x".repeat(5000) + " MOTIVO-FINAL");
    expect(limpo.length).toBeLessThanOrEqual(1501);
    expect(limpo.endsWith("MOTIVO-FINAL")).toBe(true);
  });
});

describe("classificação", () => {
  it("o 400 do Windows vira 'modelo indisponível' com status, code e subreason", () => {
    expect(classifyRobotError(ERRO_400)).toBe("modelo_indisponivel");
    expect(extractCodexErrorFacts(ERRO_400)).toEqual({ httpStatus: 400, code: "model_not_found", subreason: "model_not_in_accessible_catalog" });
  });
  it("outros tipos comuns", () => {
    expect(classifyRobotError("refresh token was revoked")).toBe("login_codex");
    expect(classifyRobotError("spawn codex ENOENT")).toBe("codex_nao_encontrado");
    expect(classifyRobotError("fetch failed")).toBe("rede");
    expect(classifyRobotError("upload falhou (HTTP 500)", "upload")).toBe("upload");
    expect(classifyRobotError("nenhum PNG novo encontrado")).toBe("sem_png");
  });
  it("conta do Codex só é aceita se for e-mail válido", () => {
    expect(parseRobotErrorBody({ error: "x", codexAccountEmail: "Conta@Ex.com" }).contexto.codexConta).toBe("conta@ex.com");
    expect(parseRobotErrorBody({ error: "x", codexAccountEmail: "nao-e-email" }).contexto.codexConta).toBeNull();
  });
});

describe("linhas de erro da saída do Codex", () => {
  it("pega o erro e deixa o prompt de fora", () => {
    const saida = ["OpenAI Codex v0.172.0", "session id: 01a2", "user", "Gere uma foto de produto em fundo branco com sombra", ERRO_400].join("\n");
    const linhas = codexErrorLines(saida);
    expect(linhas).toContain("model_not_in_accessible_catalog");
    expect(linhas).not.toContain("fundo branco");
  });
});

describe("POST /api/images/robot-error", () => {
  const req = (body: unknown, token = "tok") => new Request(`http://localhost/api/images/robot-error?token=${token}`, { method: "POST", body: JSON.stringify(body) });
  beforeEach(() => {
    verifyToken.mockReset().mockResolvedValue({ scope: "robot", projectId: "proj-1", sub: "user-1" });
    findUnique.mockReset().mockResolvedValue({ projectId: "proj-1" });
    count.mockReset().mockResolvedValue(0);
    create.mockReset().mockResolvedValue({});
  });

  it("token inválido -> 401", async () => {
    verifyToken.mockResolvedValue(null);
    expect((await POST(req({ error: "x" }))).status).toBe(401);
  });

  it("produto de outro projeto -> 404, nada gravado", async () => {
    findUnique.mockResolvedValue({ projectId: "outro" });
    expect((await POST(req({ error: "x", productId: "p1" }))).status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("grava o erro limpo e classificado na WebhookLog", async () => {
    const res = await POST(req({
      fase: "geracao", productId: "p1", slot: "1-fundo-branco", error: ERRO_400 + "\nBearer segredo123",
      model: "gpt-6.1-terra", codexVersion: "codex-cli 0.172.0", platform: "win32 10.0.26100", profileMode: "compartilhado",
      codexAccountEmail: "conta@ex.com",
    }));
    expect(res.status).toBe(200);
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({ type: "robot_error", direction: "inbound", status: "modelo_indisponivel", statusCode: 400, projectId: "proj-1", productReviewId: "p1", userId: "user-1" });
    expect(data.error).not.toContain("segredo123");
    expect(JSON.parse(data.payload)).toMatchObject({ slot: "1-fundo-branco", subreason: "model_not_in_accessible_catalog", sistema: "win32 10.0.26100", perfil: "compartilhado", codexConta: "conta@ex.com" });
  });

  it("acima do teto por hora, ignora sem gravar", async () => {
    count.mockResolvedValue(300);
    const res = await POST(req({ error: "x" }));
    expect((await res.json()).ignored).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
});
