import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  resolveAccessibleProject: vi.fn(),
  saveProjectOlistApp: vi.fn(),
  getProjectOlistApp: vi.fn(),
  getOlistCredentials: vi.fn(),
  buildOlistAuthorizationUrl: vi.fn(() => "https://accounts.tiny.test/auth"),
  signToken: vi.fn(),
  projectOlistAppUpdate: vi.fn(),
  projectOlistAppDelete: vi.fn()
}));

vi.mock("@/lib/session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/project-context", () => ({ resolveAccessibleProject: mocks.resolveAccessibleProject }));
vi.mock("@/lib/auth-token", () => ({ signToken: mocks.signToken }));
vi.mock("@/lib/olist-client", () => ({
  saveProjectOlistApp: mocks.saveProjectOlistApp,
  getProjectOlistApp: mocks.getProjectOlistApp,
  getOlistCredentials: mocks.getOlistCredentials,
  buildOlistAuthorizationUrl: mocks.buildOlistAuthorizationUrl
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    projectOlistApp: {
      update: mocks.projectOlistAppUpdate,
      delete: mocks.projectOlistAppDelete
    }
  }
}));

import { DELETE, POST } from "@/app/api/olist/app/route";
import { GET as START } from "@/app/api/olist/oauth/start/route";

function appRequest(body: unknown) {
  return new Request("http://localhost/api/olist/app", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getProjectOlistApp.mockResolvedValue({ id: "app-1", projectId: "p1" });
  mocks.getOlistCredentials.mockResolvedValue({ clientId: "id", clientSecret: "secret" });
  mocks.signToken.mockResolvedValue("signed-state");
});

describe("controle de acesso da conexao Olist", () => {
  it("cliente nao proprietario recebe 403 no POST sem salvar credenciais", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
    mocks.resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });

    const response = await POST(appRequest({ clientId: "id", clientSecret: "secret" }));

    expect(response.status).toBe(403);
    expect(mocks.saveProjectOlistApp).not.toHaveBeenCalled();
  });

  it("cliente nao proprietario recebe 403 no DELETE sem limpar tokens", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
    mocks.resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });

    const response = await DELETE(new Request("http://localhost/api/olist/app", { method: "DELETE" }));

    expect(response.status).toBe(403);
    expect(mocks.projectOlistAppUpdate).not.toHaveBeenCalled();
    expect(mocks.projectOlistAppDelete).not.toHaveBeenCalled();
  });

  it("cliente nao proprietario recebe 403 no inicio OAuth sem emitir state", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
    mocks.resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });

    const response = await START(new Request("http://localhost/api/olist/oauth/start"));

    expect(response.status).toBe(403);
    expect(mocks.signToken).not.toHaveBeenCalled();
  });

  it("operador com acesso pode salvar credenciais", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "operator-1", role: "operador" });
    mocks.resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });

    const response = await POST(appRequest({ clientId: "id", clientSecret: "secret" }));

    expect(response.status).toBe(200);
    expect(mocks.saveProjectOlistApp).toHaveBeenCalledWith("p1", "id", "secret");
  });
});
