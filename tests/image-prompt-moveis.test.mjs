import { describe, expect, it } from "vitest";
import { buildPrompt, FIDELITY, imageSetFor } from "../scripts/image-prompt.mjs";

const keys = [
  "1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial",
  "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento",
];
const prompt = (key, opts = {}) => {
  const slot = imageSetFor("moveis").find((item) => item.key === key);
  expect(slot, `Móveis precisa fornecer ${key} ao gerador`).toBeDefined();
  return buildPrompt(slot, {
    imageSet: "moveis", title: "Balcão Alfa", desc: "MDF branco. Largura total 90 cm. Sem porta.", ...opts,
  });
};

describe("prompts consumidos do conjunto fixo Móveis", () => {
  it("entrega exatamente os seis objetivos na ordem de geração", () => {
    expect(imageSetFor("moveis").map((item) => item.key)).toEqual(keys);
    expect(imageSetFor("moveis").map((item) => Boolean(item.withGraphics))).toEqual([false, false, true, true, true, true]);
  });

  it("mantém a identidade aprovada sem herdar o diretor, layouts ou preservação de marca genéricos", () => {
    for (const key of keys) {
      const output = prompt(key, {
        artDirection: { tema_mundo: "BRIEF_INDEVIDO", img2_specs: { layout: "LAYOUT_INDEVIDO" } },
        sceneOnly: true, target: "openai", plainPrint: true, sensitiveLevel: 3,
      });
      expect(output).toContain("#F7F3EE");
      expect(output).toContain("#111111");
      expect(output).toContain("#C49A6C");
      expect(output).toMatch(/Mulish|Nunito Sans/);
      expect(output).toMatch(/não escrever Mundi, Mundi Móveis/i);
      expect(output).toMatch(/não colocar logotipo/i);
      expect(output).toMatch(/nunca espelhar/i);
      expect(output).toMatch(/\$imagegen UMA vez/);
      expect(output).not.toContain(FIDELITY);
      for (const forbidden of ["BRIEF_INDEVIDO", "LAYOUT_INDEVIDO", "Reproduza o LOGOTIPO", "Gire a camera", "As 4 imagens", "COMPRA VERIFICADA", "EXCECAO DE ESTAMPA"]) {
        expect(output).not.toContain(forbidden);
      }
    }
  });

  it("produz capa branca e ambientada como par com a mesma câmera, escala e posição", () => {
    const cover = prompt(keys[0]);
    expect(cover).toContain("#FFFFFF");
    expect(cover).toMatch(/móvel inteiro, sem decoração/i);
    expect(cover).toMatch(/sem textos/i);
    const hover = prompt(keys[1], { imageCount: 5 });
    expect(hover).toMatch(/resultado.*1-moveis-fundo-branco/i);
    expect(hover).toMatch(/única imagem.*alvo/i);
    expect(hover).toMatch(/mesma câmera, escala e posição/i);
    expect(hover).toMatch(/não.*(?:recortar|reenquadrar)/i);
    expect(hover).toMatch(/não adicionar.*(?:decoração|objetos)/i);
    expect(hover).toMatch(/sem textos/i);
    expect(hover).not.toMatch(/mais amplo|Gire a camera|top-down/);
  });

  it("mantém editorial com as duas chamadas aprovadas e especificações com fatos do produto atual", () => {
    const editorial = prompt(keys[2]);
    expect(editorial).toContain("Design que organiza.");
    expect(editorial).toContain("Elegância que acolhe.");
    const specs = prompt(keys[3]);
    expect(specs).toContain("ESPECIFICAÇÕES");
    expect(specs).toContain("Balcão Alfa");
    expect(specs).toContain("Largura total 90 cm");
    expect(specs).toMatch(/omitir dados ausentes/i);
    expect(specs).toMatch(/profundidade.*apenas.*bloco/i);
    expect(specs).toMatch(/altura.*área de trabalho.*somente.*confirmad/i);
    expect(specs).not.toContain("PROIBIDO usar como argumento de venda: peso (liquido ou bruto), largura, altura, profundidade");
  });

  it("ambientada cria contexto de uso com profundidade e elementos de fundo sem alterar o produto do hover", () => {
    const hover = prompt(keys[1]);
    expect(hover).toMatch(/loja.*recepção/i);
    expect(hover).toMatch(/profundidade.*(?:segundo plano|planos)/i);
    expect(hover).toMatch(/permitir.*(?:plantas|mobiliário).*fundo/i);
    expect(hover).toMatch(/não adicionar.*objetos.*sobre.*móvel/i);
    expect(hover).toMatch(/não.*reduzir.*móvel.*(?:caber|mostrar).*ambiente/i);
    expect(hover).toMatch(/não.*apenas.*parede.*piso/i);
    expect(hover).not.toMatch(/não adicionar decoração, objetos, plantas, equipamentos, pessoas ou outros móveis/i);
  });

  it("consolida gaveta e nichos no detalhe sem criar componentes e limita acabamento ao que existe", () => {
    const detail = prompt(keys[4]);
    expect(detail).toMatch(/gaveta.*nichos.*porta/i);
    expect(detail).toMatch(/sem gaveta.*sem porta/i);
    expect(detail).toMatch(/fechad.*sem.*(?:foto|referência).*abert/i);
    expect(detail).toMatch(/não criar.*(?:corrediças|interior)/i);
    const finish = prompt(keys[5]);
    expect(finish).toMatch(/tampo.*bordas.*passa-fio/i);
    expect(finish).toMatch(/passa-fio.*somente.*exist/i);
    expect(finish).toMatch(/não.*(?:veios|madeira com veios)/i);
    expect(finish).toMatch(/espessura.*resistência.*(?:não documentad|sem comprovação)/i);
  });

  it("recebe dados e correção sem incorporar medidas ou componentes do piloto", () => {
    for (const key of keys) {
      const output = prompt(key, { correction: "Manter a lateral direita visível", imageCount: 3 });
      expect(output).toContain("Manter a lateral direita visível");
      expect(output).toContain("Balcão Alfa");
      expect(output).toContain("MDF branco. Largura total 90 cm. Sem porta.");
      expect(output).not.toMatch(/M108|M360|M230|39,9|115 cm|120 cm/);
    }
  });

  it("o close de acabamento preserva o plano e a perspectiva do tampo sem borda caída", () => {
    const finish = prompt(keys[5]);
    expect(finish).toMatch(/recorte.*mesma fotografia.*sem.*novo ângulo/i);
    expect(finish).toMatch(/tampo.*plano.*rígido.*espessura uniforme/i);
    expect(finish).toMatch(/borda caída.*(?:cunha|dobrada)/i);
    expect(finish).toMatch(/mesma direção.*mesmo ponto de fuga/i);
    expect(finish).toMatch(/ampliar menos.*junção.*(?:lateral|painel)/i);
  });

  it("não aceita uma chave de outro conjunto em Móveis nem um objetivo customizado", () => {
    expect(() => buildPrompt(imageSetFor("padrao")[0], { imageSet: "moveis" })).toThrow(/slot.*móveis/i);
    const output = buildPrompt({ key: keys[2], objective: "OBJETIVO_CUSTOMIZADO" }, { imageSet: "moveis" });
    expect(output).toContain("Design que organiza.");
    expect(output).not.toContain("OBJETIVO_CUSTOMIZADO");
  });

  it("padroniza a direção editorial do padrão 3 nas quatro artes com grafismo", () => {
    for (const key of keys.slice(2)) {
      const output = prompt(key);
      expect(output).toContain('SISTEMA EDITORIAL ÚNICO DO PADRÃO 3');
      expect(output).toMatch(/família única Mulish/i);
      expect(output).toMatch(/margens.*6%/i);
      expect(output).toMatch(/pesos 300.*400.*500/i);
      expect(output).toMatch(/sem.*(?:bold|negrito).*pesado/i);
      expect(output).toMatch(/não.*(?:pílulas|etiquetas).*caramelo/i);
      expect(output).toMatch(/mesmo.*(?:alinhamento|estilo).*todos os produtos/i);
    }
    expect(prompt(keys[0])).not.toContain('SISTEMA EDITORIAL ÚNICO DO PADRÃO 3');
    expect(prompt(keys[1])).not.toContain('SISTEMA EDITORIAL ÚNICO DO PADRÃO 3');
  });

  it("o detalhe de organização é próximo e não repete a foto inteira do móvel", () => {
    const output = prompt(keys[4]);
    expect(output).toMatch(/recorte próximo/i);
    expect(output).toMatch(/não repetir.*móvel inteiro/i);
    expect(output).toMatch(/70%.*área.*organização/i);
  });
});
