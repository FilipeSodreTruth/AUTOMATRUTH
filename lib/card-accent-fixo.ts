import type { ArtDirection } from "@/lib/image-art-direction";

// Cor de destaque TRAVADA por projeto, so para os cards de texto (slots 2 e 3).
//
// Por padrao o diretor de arte (lib/image-art-direction) escolhe uma paleta por
// PRODUTO, entao a prateleira do cliente sai com um azul aqui, um verde ali. Em
// projeto que precisa de identidade unica isso e ruido, e a regra e mecanica
// ("sempre esta cor"), nao criativa - por isso vive em codigo, e nao como mais
// uma instrucao no prompt.
//
// As fotos 1 e 4 NAO passam por aqui: continuam com a paleta decidida pela IA.
const ACCENT_POR_PROJETO: Record<string, string> = {
  // Sao Miguel (dono Marcelo)
  cmt8zh3gu02k1i6r3582fqn1x: "#02327C"
};

export function pinCardAccent(artDirection: unknown, projectId: string | null | undefined): unknown {
  const hex = projectId ? ACCENT_POR_PROJETO[projectId] : undefined;
  if (!hex || !artDirection || typeof artDirection !== "object") return artDirection;
  const pinned: ArtDirection = {
    ...(artDirection as ArtDirection),
    cor_destaque: { hex, nome: "azul da marca" }
  };
  return pinned;
}
