import { ALL_SLOTS, SIZE_CHART_SLOT, requestedSlots } from "@/lib/image-roles";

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
// worker do servidor com a chave da OpenAI; "codigo" = desenhado pelo servidor
// (satori), sem IA e sem custo. Hoje so a tabela de medidas: os numeros vem do
// que o operador digitou, entao nao ha o que um modelo pudesse errar.
//
// ATENCAO: motor NAO e a mesma coisa que papel. IMAGE_ROLES (photographic/text,
// lib/image-roles.ts) continua decidindo o MODELO usado na chamada paga; o
// conjunto decide QUEM gera. No conjunto roupa a prova social vai pro robo e a
// cena de uso vai pro pago - o inverso de hoje - sem mudar o papel de nenhuma.
export type SlotEngine = "robo" | "pago" | "codigo";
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
    { key: "4-ambientada", engine: "pago" },
    // Extra, fora de ALL_SLOTS: nao conta para "produto pronto" (4/4) - quem
    // garante isso e countsAsRequiredPhoto (lib/image-roles.ts). So o conjunto
    // roupa ganha - padrao fica intocado.
    { key: SIZE_CHART_SLOT, engine: "codigo" }
  ]
};

export function slotsOf(setId: ImageSetId): ImageSetSlot[] {
  return SLOTS_POR_CONJUNTO[setId];
}

export function enginesOf(setId: ImageSetId, engine: SlotEngine): string[] {
  return slotsOf(setId).filter((slot) => slot.engine === engine).map((slot) => slot.key);
}

// Universo de slots que o robo pode pegar em /api/images/pending.
//
// PAPEL e MOTOR sao eixos DIFERENTES e NAO podem ser cruzados: papel
// (photographic/text, IMAGE_ROLES) diz que TIPO de arte e (e qual modelo pago
// ela usa); motor (robo/pago, aqui) diz QUEM gera. Os lancadores do operador
// (iniciar-robo-fotos.cmd, scripts/robo-fotos-launcher.command) chamam com
// `--roles photographic` - no conjunto roupa isso excluia 3-avaliacoes (papel
// "text", motor "robo") e o slot ficava orfao: nenhum motor o gerava e o produto
// travava em 3/4 imagens, sem erro em lugar nenhum.
//
// Regra: no conjunto do projeto a lista de MOTORES e a autoridade; o filtro por
// papel so continua valendo no `padrao`, por compatibilidade com esses
// lancadores. Um `?slots=` EXPLICITO e pedido direto de quem chamou e vale em
// qualquer conjunto.
export function roboSlots(setId: ImageSetId, rolesParam?: string | null, slotsParam?: string | null): string[] {
  const explicito = String(slotsParam || "").trim().length > 0;
  if (explicito || setId === "padrao") return requestedSlots(rolesParam, slotsParam);
  return [...ALL_SLOTS];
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
