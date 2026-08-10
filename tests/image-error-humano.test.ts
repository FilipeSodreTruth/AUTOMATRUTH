import { describe, expect, it } from "vitest";
import { explicarImageGenError } from "@/lib/image-error-humano";

// Erro real de producao (2026-07-21), produto de moda intima.
const SEXUAL =
  "OpenAI 400: Your request was rejected by the safety system. If you believe this is an error, contact us at help.openai.com and include the request ID req_8ede8c6d464341a5bf48c49ce3b30854. safety_violations=[sexual].";

describe("explicarImageGenError", () => {
  it("sem erro -> null (nada a mostrar)", () => {
    expect(explicarImageGenError(null)).toBeNull();
    expect(explicarImageGenError("")).toBeNull();
    expect(explicarImageGenError("   ")).toBeNull();
  });

  it("safety_violations=[sexual] -> aponta moda intima/corpo, nao marca licenciada", () => {
    const r = explicarImageGenError(SEXUAL)!;
    expect(r.tipo).toBe("sexual");
    expect(r.causa).toMatch(/sens[íi]vel|corpo|[íi]ntima/i);
    // O bug que motivou esta correcao: NAO pode falar em produto licenciado aqui.
    expect(`${r.causa} ${r.oQueFazer}`).not.toMatch(/Harry Potter|Disney|licenciad/i);
    // Orienta a acao que resolve: trocar a foto de referencia.
    expect(r.oQueFazer).toMatch(/foto/i);
  });

  it("varias violacoes juntas ainda detectam sexual", () => {
    expect(explicarImageGenError("OpenAI 400: rejected. safety_violations=[violence, sexual].")!.tipo).toBe("sexual");
  });

  // A branch passou a enviar um campo chamado "moderation". Se a API recusar o
  // campo, a mensagem CONTEM a palavra moderation - e nao pode virar "seu produto
  // e licenciado": e falha de configuracao, atinge 100% dos produtos.
  it("parametro recusado pela API -> config, nunca politica de conteudo", () => {
    for (const raw of [
      "OpenAI 400: Unknown parameter: 'moderation'.",
      "OpenAI 400: Unsupported parameter: 'moderation' is not supported with this model.",
    ]) {
      const r = explicarImageGenError(raw)!;
      expect(r.tipo).toBe("config");
      expect(`${r.causa} ${r.oQueFazer}`).not.toMatch(/licenciad|Harry Potter|Disney|outra foto/i);
      expect(r.oQueFazer).toMatch(/administrador|admin/i);
    }
  });

  it("erro cru de download com (403) -> referencia, nao credencial", () => {
    const r = explicarImageGenError("Falha ao baixar a referencia (403).")!;
    expect(r.tipo).toBe("referencia");
  });

  it("content filters (sem a palavra policy) -> safety, nao desconhecido", () => {
    expect(explicarImageGenError("OpenAI 400: This request has been blocked by our content filters.")!.tipo).toBe("safety");
  });

  it("safety sem detalhe -> tipo safety, cita marca licenciada como possibilidade", () => {
    const r = explicarImageGenError("OpenAI 400: Your request was rejected by the safety system.")!;
    expect(r.tipo).toBe("safety");
    expect(`${r.causa} ${r.oQueFazer}`).toMatch(/licenciad|marca/i);
  });

  it("moderation_blocked tambem cai em safety", () => {
    expect(explicarImageGenError("OpenAI 400: blocked. code=moderation_blocked")!.tipo).toBe("safety");
  });

  it("falha de download da referencia -> manda trocar a foto, sem falar de politica", () => {
    const raw =
      "Nao foi possivel baixar nenhuma das 3 foto(s) de referencia (o site bloqueia o servidor). Escolha outra foto de referencia ou suba a sua em \"Minhas fotos\".";
    const r = explicarImageGenError(raw)!;
    expect(r.tipo).toBe("referencia");
    expect(`${r.causa} ${r.oQueFazer}`).not.toMatch(/pol[íi]tica|seguran|licenciad/i);
  });

  it("sem credito / teto de gasto -> problema de conta, nao do produto", () => {
    for (const raw of [
      "OpenAI 429: You exceeded your current quota, please check your plan and billing details. code=insufficient_quota",
      "OpenAI 400: Billing hard limit has been reached",
    ]) {
      const r = explicarImageGenError(raw)!;
      expect(r.tipo).toBe("cota");
      expect(r.oQueFazer).toMatch(/administrador|admin|conta/i);
      // Nao pode sugerir trocar foto: nao e o produto que esta errado.
      expect(r.oQueFazer).not.toMatch(/outra foto/i);
    }
  });

  it("chave invalida -> credencial", () => {
    const r = explicarImageGenError("OpenAI 401: Incorrect API key provided: sk-xxx")!;
    expect(r.tipo).toBe("credencial");
    expect(r.oQueFazer).toMatch(/administrador|admin/i);
  });

  it("erro desconhecido -> nao inventa causa, mas orienta o desbloqueio", () => {
    const r = explicarImageGenError("OpenAI 500: upstream connect error")!;
    expect(r.tipo).toBe("desconhecido");
    expect(r.oQueFazer).toMatch(/Já tenho minhas fotos|minhas fotos/i);
  });
});

it('"no credits remaining" (mensagem atual da OpenAI) cai no tipo cota', () => {
  const out = explicarImageGenError("Conta OpenAI do time ALPHA I sem créditos (recarregue e re-libere): You have no credits remaining. Add credits to continue using the API.");
  expect(out?.tipo).toBe("cota");
});
