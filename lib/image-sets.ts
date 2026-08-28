// Conjunto de imagens de um projeto. "padrao" e o de sempre (4 artes); "roupa" e
// o conjunto de vestuario (ver docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md).
// Ponto UNICO de validacao: rota e UI perguntam aqui, ninguem compara string solta.
export type ImageSetId = "padrao" | "roupa";

export const IMAGE_SETS: Array<{ id: ImageSetId; label: string }> = [
  { id: "padrao", label: "Padrão" },
  { id: "roupa", label: "Roupa" }
];

export function parseImageSet(value: unknown): ImageSetId | null {
  const found = IMAGE_SETS.find((set) => set.id === value);
  return found ? found.id : null;
}

export function imageSetLabel(value: unknown): string {
  return IMAGE_SETS.find((set) => set.id === value)?.label ?? "Padrão";
}

// Motor que gera cada arte. "robo" = Codex no PC do operador (R$0); "pago" =
// worker do servidor com a chave da OpenAI.
//
// ATENCAO: motor NAO e a mesma coisa que papel. IMAGE_ROLES (photographic/text,
// lib/image-roles.ts) continua decidindo o MODELO usado na chamada paga; o
// conjunto decide QUEM gera. No conjunto roupa a prova social vai pro robo e a
// cena de uso vai pro pago - o inverso de hoje - sem mudar o papel de nenhuma.
export type SlotEngine = "robo" | "pago";
export type ImageSetSlot = { key: string; engine: SlotEngine };

// Os dois conjuntos usam as MESMAS chaves de slot de proposito: assim claim,
// contagem de export, lista de produtos e painel de imagens seguem funcionando
// sem alteracao. O que muda e o motor (aqui) e o prompt (scripts/image-prompt.mjs).
const SLOTS_POR_CONJUNTO: Record<ImageSetId, ImageSetSlot[]> = {
  padrao: [
    { key: "1-fundo-branco", engine: "robo" },
    { key: "2-especificacoes", engine: "pago" },
    { key: "3-avaliacoes", engine: "pago" },
    { key: "4-ambientada", engine: "robo" }
  ],
  roupa: [
    { key: "1-fundo-branco", engine: "robo" },
    { key: "2-especificacoes", engine: "pago" },
    { key: "3-avaliacoes", engine: "robo" },
    { key: "4-ambientada", engine: "pago" }
  ]
};

export function slotsOf(setId: ImageSetId): ImageSetSlot[] {
  return SLOTS_POR_CONJUNTO[setId];
}

export function enginesOf(setId: ImageSetId, engine: SlotEngine): string[] {
  return slotsOf(setId).filter((slot) => slot.engine === engine).map((slot) => slot.key);
}

// LEITOR UNICO do conjunto de um projeto. Ninguem le project.imageSet direto.
//
// Regra do dono: conta CLIENTE nao tem nada desta funcionalidade. Mesmo que
// alguem marque "roupa" num projeto de cliente por engano ou por script, ele
// recebe o conjunto padrao - o fluxo do cliente (que ja gera as 4 no worker
// pago, ver pendingWorkerSlots) continua exatamente como esta hoje.
//
// CRITICO: owner e obrigatorio no tipo (nao tem ?) para falhar FECHADO. Se um
// caller nao trouxer a relacao owner na query Prisma, o tsc vai quebrar na hora,
// nao em producao. No schema, Project.owner e relacao obrigatoria (owner User
// @relation(...)), entao select: { owner: { select: { clientAccountId: true } } }
// sempre traz - o tipo so exige isso.
export function imageSetOf(
  project: { imageSet?: string | null; owner: { clientAccountId: string | null } } | null | undefined
): ImageSetId {
  if (!project) return "padrao";
  if (project.owner.clientAccountId) return "padrao";
  return parseImageSet(project.imageSet) ?? "padrao";
}
