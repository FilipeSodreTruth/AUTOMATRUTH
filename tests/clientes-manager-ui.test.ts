// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { routerRefresh } = vi.hoisted(() => ({ routerRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));

import { ClientesManager, type ClienteRow } from "@/components/clientes/ClientesManager";

function changeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function inputByPlaceholder(container: HTMLElement, placeholder: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
  if (!found) throw new Error(`Campo "${placeholder}" nao encontrado.`);
  return found;
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`Botao "${text}" nao encontrado.`);
  return found;
}

const conta = (usage: Partial<ClienteRow["usage"]> | null = {}): ClienteRow => ({
  id: "acc1",
  name: "Loja do Joao",
  notes: null,
  suspended: false,
  createdAt: "2026-07-01T12:00:00.000Z",
  usage: usage
    ? ({
        state: "ativa",
        totalCredits: 100,
        consumed: 10,
        balance: 90,
        reserved: 5,
        importAvailable: 85,
        validUntil: "2026-08-30T12:00:00.000Z",
        graceUntil: null,
        ...usage,
      } as ClienteRow["usage"])
    : null,
  users: [],
  grants: [],
  consumptions: [],
});

let container: HTMLElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  routerRefresh.mockReset();
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes("/api/teams")) return { ok: true, json: async () => ({ ok: true, teams: [] }) };
    return { ok: true, json: async () => ({ ok: true, grant: { credits: 100 } }) };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(account: ClienteRow) {
  await act(async () => {
    root.render(createElement(ClientesManager, { accounts: [account] }));
  });
}

function grantsCall() {
  return fetchMock.mock.calls.find(([url]) => String(url).includes("/grants"));
}

async function concederPacote(valor: string) {
  await act(async () => {
    changeInput(inputByPlaceholder(container, "Cadastros"), "100");
    changeInput(inputByPlaceholder(container, "Dias de acesso"), "30");
    if (valor) changeInput(inputByPlaceholder(container, "Valor R$ (opcional)"), valor);
  });
  await act(async () => {
    buttonByText(container, "Conceder pacote").click();
  });
}

describe("ClientesManager - valor cobrado do pacote", () => {
  it("1.497 (milhar pt-BR) vira 1497, nao 1,497", async () => {
    await render(conta());
    await concederPacote("1.497");
    const call = grantsCall();
    expect(call).toBeDefined();
    expect(JSON.parse(String(call![1].body))).toMatchObject({ credits: 100, accessDays: 30, amountBrl: 1497 });
  });

  it("1.234,56 vira 1234.56 (nao vira null silencioso)", async () => {
    await render(conta());
    await concederPacote("1.234,56");
    expect(JSON.parse(String(grantsCall()![1].body)).amountBrl).toBe(1234.56);
  });

  it("valor invalido: erro visivel na secao e nada e enviado", async () => {
    await render(conta());
    await concederPacote("abc");
    expect(grantsCall()).toBeUndefined();
    expect(container.textContent).toMatch(/[Vv]alor/);
    expect(container.textContent).toMatch(/inválido/);
  });

  it("campo vazio: envia amountBrl null (venda sem valor registrado)", async () => {
    await render(conta());
    await concederPacote("");
    expect(JSON.parse(String(grantsCall()![1].body)).amountBrl).toBeNull();
  });
});

describe("ClientesManager - texto da carencia", () => {
  it("descreve o comportamento real: revisar e exportar, sem prometer finalizar", async () => {
    await render(conta({ state: "grace", graceUntil: "2026-08-30T12:00:00.000Z" }));
    const texto = container.textContent || "";
    expect(texto).toMatch(/carência/i);
    expect(texto).toMatch(/export/i);
    expect(texto).not.toMatch(/pode finalizar/i);
  });
});
