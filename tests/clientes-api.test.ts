import { describe, expect, it, vi, beforeEach } from "vitest";

// Rotas admin de contas cliente. Prisma, sessao e o calculo de uso (que faz
// varias queries) sao mockados: aqui interessa contrato HTTP, validacao e
// trilha de auditoria - nao o SQL.
const prismaMock = vi.hoisted(() => ({
  clientAccount: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  creditGrant: { create: vi.fn(), findMany: vi.fn() },
  creditConsumption: { findMany: vi.fn() },
  user: { findUnique: vi.fn(), create: vi.fn() },
  team: { findUnique: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const { getAccountUsage } = vi.hoisted(() => ({ getAccountUsage: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: (user: any) => user?.role === "admin",
  isCliente: (user: any) => user?.role === "cliente",
}));
vi.mock("@/lib/client-account-db", () => ({ getAccountUsage }));

import { GET as listarContas, POST as criarConta } from "@/app/api/clientes/route";
import { GET as detalheConta, PATCH as editarConta } from "@/app/api/clientes/[id]/route";
import { POST as concederPacote } from "@/app/api/clientes/[id]/grants/route";
import { POST as criarUsuario } from "@/app/api/users/route";
import { getSessionUser } from "@/lib/session";

const admin = { id: "adm1", email: "admin@truth", name: "Admin", role: "admin" };
const operador = { id: "op1", email: "op@truth", name: "Op", role: "operador" };

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (url: string, body: unknown) =>
  new Request(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const patch = (url: string, body: unknown) =>
  new Request(url, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const usageFake = {
  state: "ativa",
  totalCredits: 100,
  consumed: 10,
  balance: 90,
  validUntil: new Date("2026-12-01"),
  limitReachedAt: null,
  graceUntil: null,
  accountId: "acc1",
  accountName: "Loja X",
  reserved: 5,
  importAvailable: 85,
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.auditLog.create.mockResolvedValue({ id: "log1" });
});

describe("guard de admin", () => {
  const casos: Array<[string, () => Promise<Response>]> = [
    ["GET /api/clientes", () => listarContas()],
    ["POST /api/clientes", () => criarConta(post("http://localhost/api/clientes", { name: "Loja X" }))],
    ["GET /api/clientes/[id]", () => detalheConta(new Request("http://localhost/api/clientes/acc1"), params("acc1"))],
    ["PATCH /api/clientes/[id]", () => editarConta(patch("http://localhost/api/clientes/acc1", { name: "Nova" }), params("acc1"))],
    [
      "POST /api/clientes/[id]/grants",
      () => concederPacote(post("http://localhost/api/clientes/acc1/grants", { credits: 10, accessDays: 30 }), params("acc1")),
    ],
  ];

  it.each(casos)("%s: operador leva 403", async (_nome, chamar) => {
    vi.mocked(getSessionUser).mockResolvedValue(operador as any);
    const resposta = await chamar();
    expect(resposta.status).toBe(403);
    expect(prismaMock.clientAccount.create).not.toHaveBeenCalled();
    expect(prismaMock.creditGrant.create).not.toHaveBeenCalled();
  });

  it.each(casos)("%s: sem sessao leva 403", async (_nome, chamar) => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    expect((await chamar()).status).toBe(403);
  });
});

describe("GET /api/clientes", () => {
  it("devolve cada conta com seus usuarios e o uso calculado", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.findMany.mockResolvedValue([
      { id: "acc1", name: "Loja X", notes: null, suspendedAt: null, createdAt: new Date("2026-01-01"), users: [{ id: "u1", email: "c@x", name: "C" }] },
    ]);
    getAccountUsage.mockResolvedValue(usageFake);

    const resposta = await listarContas();
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo.ok).toBe(true);
    expect(corpo.accounts).toHaveLength(1);
    expect(corpo.accounts[0]).toMatchObject({ id: "acc1", name: "Loja X", users: [{ id: "u1", email: "c@x" }] });
    expect(corpo.accounts[0].usage).toMatchObject({ state: "ativa", balance: 90, importAvailable: 85 });
    expect(getAccountUsage).toHaveBeenCalledWith("acc1");
  });
});

describe("POST /api/clientes", () => {
  it("sem nome: 400 e nao cria", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await criarConta(post("http://localhost/api/clientes", { name: "   " }));
    expect(resposta.status).toBe(400);
    expect((await resposta.json()).error).toMatch(/nome/i);
    expect(prismaMock.clientAccount.create).not.toHaveBeenCalled();
  });

  it("com nome: cria a conta", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.create.mockResolvedValue({ id: "acc9", name: "Loja Y", notes: "obs" });

    const resposta = await criarConta(post("http://localhost/api/clientes", { name: " Loja Y ", notes: "obs" }));
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo).toMatchObject({ ok: true, account: { id: "acc9", name: "Loja Y" } });
    expect(prismaMock.clientAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "Loja Y", notes: "obs" } }));
  });
});

describe("GET /api/clientes/[id]", () => {
  it("conta inexistente: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.findUnique.mockResolvedValue(null);
    const resposta = await detalheConta(new Request("http://localhost/api/clientes/nada"), params("nada"));
    expect(resposta.status).toBe(404);
  });

  it("devolve conta, uso, grants e no maximo 100 consumos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.findUnique.mockResolvedValue({ id: "acc1", name: "Loja X", notes: null, suspendedAt: null, users: [] });
    prismaMock.creditGrant.findMany.mockResolvedValue([{ id: "g1", credits: 100, accessDays: 30 }]);
    prismaMock.creditConsumption.findMany.mockResolvedValue([{ id: "c1", productName: "Mangueira" }]);
    getAccountUsage.mockResolvedValue(usageFake);

    const resposta = await detalheConta(new Request("http://localhost/api/clientes/acc1"), params("acc1"));
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo.ok).toBe(true);
    expect(corpo.account).toMatchObject({ id: "acc1", name: "Loja X" });
    expect(corpo.usage).toMatchObject({ state: "ativa" });
    expect(corpo.grants).toHaveLength(1);
    expect(corpo.consumptions).toHaveLength(1);
    expect(prismaMock.creditConsumption.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });
});

describe("PATCH /api/clientes/[id]", () => {
  beforeEach(() => {
    prismaMock.clientAccount.findUnique.mockResolvedValue({ id: "acc1", name: "Loja X", notes: null, suspendedAt: null });
    prismaMock.clientAccount.update.mockResolvedValue({ id: "acc1", name: "Loja X" });
  });

  it("suspended=true: grava suspendedAt e audita client.suspend", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await editarConta(patch("http://localhost/api/clientes/acc1", { suspended: true }), params("acc1"));

    expect(resposta.status).toBe(200);
    expect((await resposta.json()).ok).toBe(true);
    const dados = prismaMock.clientAccount.update.mock.calls[0][0].data;
    expect(dados.suspendedAt).toBeInstanceOf(Date);
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "client.suspend", targetType: "clientAccount", targetId: "acc1" }) })
    );
  });

  it("suspended=false: limpa suspendedAt e audita client.reactivate", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await editarConta(patch("http://localhost/api/clientes/acc1", { suspended: false }), params("acc1"));

    expect(resposta.status).toBe(200);
    expect(prismaMock.clientAccount.update.mock.calls[0][0].data.suspendedAt).toBeNull();
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "client.reactivate" }) })
    );
  });

  it("nome e notas: atualiza sem auditar suspensao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await editarConta(patch("http://localhost/api/clientes/acc1", { name: " Loja Z ", notes: "nova obs" }), params("acc1"));

    expect(resposta.status).toBe(200);
    expect(prismaMock.clientAccount.update.mock.calls[0][0].data).toMatchObject({ name: "Loja Z", notes: "nova obs" });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it("conta inexistente: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.findUnique.mockResolvedValue(null);
    const resposta = await editarConta(patch("http://localhost/api/clientes/nada", { name: "X" }), params("nada"));
    expect(resposta.status).toBe(404);
  });
});

describe("POST /api/clientes/[id]/grants", () => {
  beforeEach(() => {
    prismaMock.clientAccount.findUnique.mockResolvedValue({ id: "acc1", name: "Loja X" });
    prismaMock.creditGrant.create.mockResolvedValue({ id: "g9", clientAccountId: "acc1", credits: 100, accessDays: 30 });
  });

  it.each([
    ["credits zero", { credits: 0, accessDays: 30 }],
    ["credits negativo", { credits: -5, accessDays: 30 }],
    ["credits nao numerico", { credits: "dez", accessDays: 30 }],
    ["accessDays zero", { credits: 10, accessDays: 0 }],
    ["accessDays negativo", { credits: 10, accessDays: -1 }],
  ])("%s: 400 e nao cria grant", async (_nome, corpo) => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await concederPacote(post("http://localhost/api/clientes/acc1/grants", corpo), params("acc1"));
    expect(resposta.status).toBe(400);
    expect(prismaMock.creditGrant.create).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it("conta inexistente: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.clientAccount.findUnique.mockResolvedValue(null);
    const resposta = await concederPacote(post("http://localhost/api/clientes/nada/grants", { credits: 10, accessDays: 30 }), params("nada"));
    expect(resposta.status).toBe(404);
    expect(prismaMock.creditGrant.create).not.toHaveBeenCalled();
  });

  it("valido: cria grant com o e-mail do admin e audita client.grant", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    const resposta = await concederPacote(
      post("http://localhost/api/clientes/acc1/grants", { credits: 100, accessDays: 30, amountBrl: 1990.5, note: "renovacao" }),
      params("acc1")
    );
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo).toMatchObject({ ok: true, grant: { id: "g9" } });
    expect(prismaMock.creditGrant.create).toHaveBeenCalledWith({
      data: { clientAccountId: "acc1", credits: 100, accessDays: 30, amountBrl: 1990.5, grantedByEmail: "admin@truth", note: "renovacao" },
    });

    const auditoria = prismaMock.auditLog.create.mock.calls[0][0].data;
    expect(auditoria).toMatchObject({ action: "client.grant", targetType: "clientAccount", targetId: "acc1", actorEmail: "admin@truth" });
    expect(JSON.parse(auditoria.detail)).toEqual({ credits: 100, accessDays: 30, amountBrl: 1990.5 });
  });

  it("amountBrl e note opcionais viram null", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    await concederPacote(post("http://localhost/api/clientes/acc1/grants", { credits: 10, accessDays: 7 }), params("acc1"));
    expect(prismaMock.creditGrant.create.mock.calls[0][0].data).toMatchObject({ amountBrl: null, note: null });
  });
});

describe("POST /api/users com role cliente", () => {
  const base = { email: "novo@loja", password: "senha12345", name: "Cliente" };

  beforeEach(() => {
    vi.mocked(getSessionUser).mockResolvedValue(admin as any);
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.clientAccount.findUnique.mockResolvedValue({ id: "acc1" });
    prismaMock.team.findUnique.mockResolvedValue({ id: "team1" });
    prismaMock.user.create.mockResolvedValue({ id: "u9", email: "novo@loja", name: "Cliente", role: "cliente" });
  });

  it("sem clientAccountId: 400 com aviso de conta cliente", async () => {
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, role: "cliente", teamId: "team1" }));
    expect(resposta.status).toBe(400);
    expect((await resposta.json()).error).toBe("Usuário cliente precisa de uma conta cliente.");
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("sem teamId: 400 avisando que o time gera as 4 fotos", async () => {
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, role: "cliente", clientAccountId: "acc1" }));
    expect(resposta.status).toBe(400);
    expect((await resposta.json()).error).toBe("Usuário cliente precisa de um time (conta OpenAI) para gerar as 4 fotos.");
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("conta cliente inexistente: 400", async () => {
    prismaMock.clientAccount.findUnique.mockResolvedValue(null);
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, role: "cliente", clientAccountId: "xxx", teamId: "team1" }));
    expect(resposta.status).toBe(400);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("time inexistente: 400", async () => {
    prismaMock.team.findUnique.mockResolvedValue(null);
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, role: "cliente", clientAccountId: "acc1", teamId: "xxx" }));
    expect(resposta.status).toBe(400);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("com conta e time validos: cria com role cliente", async () => {
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, role: "cliente", clientAccountId: "acc1", teamId: "team1" }));
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo).toMatchObject({ ok: true, user: { role: "cliente" } });
    expect(prismaMock.user.create.mock.calls[0][0].data).toMatchObject({
      email: "novo@loja",
      role: "cliente",
      clientAccountId: "acc1",
      teamId: "team1",
    });
  });

  it("operador continua sem conta cliente nem time", async () => {
    prismaMock.user.create.mockResolvedValue({ id: "u8", email: "op@loja", name: null, role: "operador" });
    const resposta = await criarUsuario(post("http://localhost/api/users", { ...base, email: "op@loja", role: "operador" }));

    expect(resposta.status).toBe(200);
    expect(prismaMock.user.create.mock.calls[0][0].data).toMatchObject({ role: "operador", clientAccountId: null, teamId: null });
  });
});
