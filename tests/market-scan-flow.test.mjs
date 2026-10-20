import { describe, expect, it, vi } from "vitest";
import { aguardarLoginDoMl, BloqueioDoMl, executarFila, LoginNecessarioDoMl, resolverConfiguracao, verificarRespostaDoMl } from "../scripts/market-scan-flow.mjs";

function pageFake({ login = true, url = "https://www.mercadolivre.com.br/" } = {}) {
  let current = url;
  let loginVisible = login;
  return {
    goto: vi.fn(async (target) => { current = target; }),
    url: () => current,
    isClosed: () => false,
    getByRole: () => ({ first: () => ({ isVisible: async () => loginVisible, click: async () => { current = "https://www.mercadolivre.com.br/registration/login"; } }) }),
    completar: () => { loginVisible = false; current = "https://www.mercadolivre.com.br/"; }
  };
}

function fluxo(overrides = {}) {
  const eventos = [];
  let index = 0;
  const deps = {
    prepararSessao: vi.fn(async () => { eventos.push("login"); }),
    pedirItem: vi.fn(async () => ++index <= 1 ? { item: { id: `p${index}`, nome: "Produto" } } : { done: true }),
    capturar: vi.fn(async () => [{ id: "MLB1" }]),
    gravar: vi.fn(async () => ({ gravados: 1 })),
    esperar: vi.fn(async (ms) => { eventos.push(ms); }),
    avisar: vi.fn(),
    ...overrides
  };
  return { deps, eventos };
}

describe("varredura com login inicial", () => {
  it("reutiliza o perfil do login e não permite intervalo abaixo de 20 segundos", () => {
    expect(resolverConfiguracao({}, "/operador")).toEqual({ perfil: "/operador/.automatruth-chrome", intervaloMs: 20_000 });
    expect(resolverConfiguracao({ intervalo: "1", perfil: "/perfil-customizado" }, "/operador")).toEqual({ perfil: "/perfil-customizado", intervaloMs: 20_000 });
    expect(resolverConfiguracao({ intervalo: "45" }, "/operador").intervaloMs).toBe(45_000);
    expect(() => resolverConfiguracao({ intervalo: "abc" }, "/operador")).toThrow(/intervalo/i);
  });

  it("aguarda confirmação humana e não aceita Enter com login ainda pendente", async () => {
    const page = pageFake();
    let confirmations = 0;
    const confirmar = vi.fn(async () => { if (++confirmations === 2) page.completar(); });
    await aguardarLoginDoMl(page, { confirmar, avisar: vi.fn() });
    expect(page.goto).toHaveBeenCalledWith("https://www.mercadolivre.com.br/", expect.any(Object));
    expect(confirmar).toHaveBeenCalledTimes(2);
  });

  it("mesmo com sessão salva pede confirmação antes de começar", async () => {
    const page = pageFake({ login: false });
    const confirmar = vi.fn(async () => {});
    await aguardarLoginDoMl(page, { confirmar, avisar: vi.fn() });
    expect(confirmar).toHaveBeenCalledOnce();
  });

  it("se abrir o link de login demorar, mantém a etapa manual disponível", async () => {
    const page = pageFake();
    const entrar = page.getByRole().first();
    page.getByRole = () => ({ first: () => ({ ...entrar, click: async () => { throw new Error("Navigation timeout"); } }) });
    const confirmar = vi.fn(async () => { page.completar(); });
    await aguardarLoginDoMl(page, { confirmar, avisar: vi.fn() });
    expect(confirmar).toHaveBeenCalledOnce();
  });

  it("não reivindica produto enquanto o operador ainda está no login", async () => {
    let concluir;
    const { deps } = fluxo({ prepararSessao: () => new Promise((r) => { concluir = r; }) });
    const running = executarFila(deps);
    await Promise.resolve();
    expect(deps.pedirItem).not.toHaveBeenCalled();
    expect(deps.capturar).not.toHaveBeenCalled();
    concluir();
    expect(await running).toEqual({ feitos: 1, falhas: 0 });
  });

  it("pausa antes das buscas e por dois minutos a cada dez, sem espera real no teste", async () => {
    let index = 0;
    const { deps } = fluxo({ pedirItem: async () => ++index <= 11 ? { item: { id: `p${index}`, nome: "Produto" } } : { done: true } });
    await executarFila(deps);
    expect(deps.esperar.mock.calls.map(([ms]) => ms)).toEqual([...Array(10).fill(20_000), 120_000]);
    expect(deps.capturar).toHaveBeenCalledTimes(11);
  });

  it("ao expirar a sessão, aguarda login e retoma o mesmo produto", async () => {
    const { deps } = fluxo();
    deps.capturar.mockRejectedValueOnce(new LoginNecessarioDoMl("Login pendente"));
    expect(await executarFila(deps)).toEqual({ feitos: 1, falhas: 0 });
    expect(deps.prepararSessao).toHaveBeenCalledTimes(2);
    expect(deps.capturar.mock.calls.map(([nome]) => nome)).toEqual(["Produto", "Produto"]);
    expect(deps.gravar).toHaveBeenCalledOnce();
  });

  it.each([403, 429])("interrompe a rodada em HTTP %s sem buscar outros produtos", async (status) => {
    const { deps } = fluxo({ capturar: async () => verificarRespostaDoMl({ url: () => "https://lista.mercadolivre.com.br/produto" }, { status: () => status, ok: () => false }) });
    await expect(executarFila(deps)).rejects.toBeInstanceOf(BloqueioDoMl);
    expect(deps.pedirItem).toHaveBeenCalledOnce();
    expect(deps.gravar).not.toHaveBeenCalled();
  });

  it("redirecionamento de verificação exige intervenção humana", () => {
    expect(() => verificarRespostaDoMl({ url: () => "https://www.mercadolivre.com.br/gz/account-verification" }, { status: () => 200, ok: () => true })).toThrow(LoginNecessarioDoMl);
  });
  it.each([403, 429])("HTTP %s continua fatal mesmo na página de verificação", (status) => {
    try {
      verificarRespostaDoMl({ url: () => "https://www.mercadolivre.com.br/gz/account-verification" }, { status: () => status, ok: () => false });
      expect.fail("Deveria interromper");
    } catch (error) {
      expect(error).toBeInstanceOf(BloqueioDoMl);
      expect(error).not.toBeInstanceOf(LoginNecessarioDoMl);
    }
  });
  it("não aceita a página inicial bloqueada como login concluído", async () => {
    const page = pageFake({ login: false });
    page.goto.mockResolvedValue({ status: () => 403, ok: () => false });
    const confirmar = vi.fn(async () => {});
    await expect(aguardarLoginDoMl(page, { confirmar, avisar: vi.fn() })).rejects.toBeInstanceOf(BloqueioDoMl);
    expect(confirmar).not.toHaveBeenCalled();
  });
  it("se o operador fechar o navegador, encerra sem pegar outro produto", async () => {
    const { deps } = fluxo({ navegadorAberto: () => false });
    await expect(executarFila(deps)).rejects.toBeInstanceOf(BloqueioDoMl);
    expect(deps.pedirItem).not.toHaveBeenCalled();
  });
});
