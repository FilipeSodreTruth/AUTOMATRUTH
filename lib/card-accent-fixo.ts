import type { ArtDirection } from "@/lib/image-art-direction";

// Cor de destaque TRAVADA por projeto, so para os cards de texto (slots 2 e 3).
//
// Por padrao o diretor de arte (lib/image-art-direction) escolhe uma paleta por
// PRODUTO, entao a prateleira do cliente sai com um azul aqui, um verde ali. Em
// projeto que precisa de identidade unica isso e ruido, e a regra e mecanica
// ("sempre esta cor"), nao criativa - por isso vive em codigo, e nao como mais
// uma instrucao no prompt.
//
// pinCardAccent atua nos cards; pinProjectPhotoAccent aplica a identidade SOS tambem nas fotos.
const ACCENT_POR_PROJETO: Record<string, string> = {
  // Sao Miguel (dono Marcelo)
  cmt8zh3gu02k1i6r3582fqn1x: "#02327C",
  // SOS Ponto Óleo e Filtro
  cmwko7s2m0p32hr8d313jmpnj: "#FFF805"
};

// Neste projeto a identidade amarela tambem acompanha as fotos ambientadas.
export function pinProjectPhotoAccent(artDirection: unknown, projectId: string | null | undefined): unknown {
  if (projectId !== "cmwko7s2m0p32hr8d313jmpnj") return artDirection;
  const brief = artDirection && typeof artDirection === "object" ? artDirection as ArtDirection : {};
  return {
    ...brief,
    cor_destaque: { hex: "#FFF805", nome: "amarelo da marca" },
    dna_visual: `Identidade SOS Ponto Óleo e Filtro: amarelo #FFF805 predominante nos fundos, elementos de cena e grafismos. Preserve as cores reais do produto e das embalagens; a foto principal continua com fundo branco. Texto em preto/grafite para contraste.`,
  } satisfies ArtDirection;
}

export function pinCardAccent(artDirection: unknown, projectId: string | null | undefined): unknown {
  const hex = projectId ? ACCENT_POR_PROJETO[projectId] : undefined;
  if (!hex || !artDirection || typeof artDirection !== "object") return artDirection;
  const pinned: ArtDirection = {
    ...(artDirection as ArtDirection),
    cor_destaque: { hex, nome: hex === "#FFF805" ? "amarelo da marca" : "azul da marca" }
  };
  return pinned;
}
