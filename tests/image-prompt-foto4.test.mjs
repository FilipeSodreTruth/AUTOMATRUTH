import { describe, expect, it } from "vitest";
import { IMAGE_SET, buildPrompt, commonRules } from "../scripts/image-prompt.mjs";

const slot4 = IMAGE_SET.find((i) => i.key === "4-ambientada");
const p = (opts = {}) => buildPrompt(slot4, { title: "T", desc: "d", ...opts });

describe("foto 4 (ambientada) - anatomia e mecanismo", () => {
  it("proibe anatomia incompleta em vez de so proibir rosto", () => {
    const out = p();
    expect(out).toContain("ANATOMIA COMPLETA");
    expect(out).toContain("mao ou pe faltando");
    expect(out).toContain("nunca terminar no vazio");
  });

  it("diz COMO tirar o rosto, para nao cortar a pessoa em lugar arbitrario", () => {
    const out = p();
    expect(out).toContain("DE COSTAS");
    expect(out).toContain("limite natural do enquadramento");
  });

  it("proibe inventar o funcionamento/abertura do produto", () => {
    const out = p();
    expect(out).toContain("MECANISMO");
    expect(out).toContain("Nao deduza por onde abre");
    expect(out).toContain("FECHADO/INTACTO");
  });

  it("as regras de anatomia valem nos dois alvos (robo e API)", () => {
    for (const target of ["codex", "openai"]) {
      expect(commonRules(target)).toContain("ANATOMIA COMPLETA");
      expect(commonRules(target)).toContain("Sem rosto humano visivel");
    }
  });

  it("cena-so (composite) tambem carrega a regra de anatomia", () => {
    expect(commonRules("openai", { sceneOnly: true })).toContain("ANATOMIA COMPLETA");
  });
});

describe("nao inventar embalagem/acessorio que nao esta na foto", () => {
  const comGrafismo = IMAGE_SET.find((i) => i.key === "2-especificacoes");
  const brief = { cor_destaque: { hex: "#E11" }, img2_specs: { headline: "H" } };

  it("a caixa so entra se aparecer na foto de referencia", () => {
    const out = buildPrompt(comGrafismo, { title: "T", desc: "d", artDirection: brief, target: "openai" });
    expect(out).toContain("APENAS se a caixa aparecer NA FOTO DE REFERENCIA");
    expect(out).not.toContain("quando o produto tiver caixa");
  });

  it("FIDELITY veta completar o kit pela categoria ou pela descricao", () => {
    for (const key of ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      const out = buildPrompt(IMAGE_SET.find((i) => i.key === key), { title: "T", desc: "d" });
      expect(out).toContain("O QUE NAO APARECE NA FOTO NAO EXISTE NA IMAGEM");
      expect(out).toContain("Nao complete o kit");
    }
  });
});
