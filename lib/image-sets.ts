import { ALL_SLOTS, REFERENCE_SLOTS, SIZE_CHART_SLOT, requestedSlots } from "@/lib/image-roles";
import { FURNITURE_IMAGE_SET } from "../scripts/furniture-image-set.mjs";

// Conjunto de imagens de um projeto. "padrao" e o de sempre (4 artes); "roupa" e
// o conjunto de vestuario; "moveis" tem seis slots próprios gerados pelo Codex.
// Ponto UNICO de validacao: rota e UI perguntam aqui, ninguem compara string solta.
export type ImageSetId = "padrao" | "roupa" | "moveis";

export const IMAGE_SETS: Array<{ id: ImageSetId; label: string }> = [
  { id: "padrao", label: "Padrão" },
  { id: "roupa", label: "Roupa" },
  { id: "moveis", label: "Móveis" }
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

// Padrão e Roupa usam as MESMAS chaves de slot de proposito: assim claim,
// contagem de export, lista de produtos e painel de imagens seguem funcionando
// sem alteracao. O que muda e o motor (aqui) e o prompt (scripts/image-prompt.mjs).
const SLOTS_POR_CONJUNTO: Record<ImageSetId, ImageSetSlot[]> = {
  padrao: [
    { key: "1-fundo-branco", engine: "robo" },
    { key: "2-especificacoes", engine: "pago" },
    { key: "3-avaliacoes", engine: "pago" },
    { key: "4-ambientada", engine: "robo" }
  ],
  moveis: FURNITURE_IMAGE_SET.map(({ key }) => ({ key, engine: "robo" })),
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

export function requiredSlotsOf(setId: unknown = "padrao"): string[] {
  return slotsOf(parseImageSet(setId) ?? "padrao").filter((slot) => slot.key !== SIZE_CHART_SLOT).map((slot) => slot.key);
}

export function imageSlotDefinitions(setId: unknown = "padrao"): Array<{ key: string; label: string }> {
  if (setId === "moveis") return FURNITURE_IMAGE_SET.map(({ key, label }) => ({ key, label }));
  return [
    { key: "1-fundo-branco", label: "Fundo branco" },
    { key: "2-especificacoes", label: "Especificações" },
    { key: "3-avaliacoes", label: "Avaliações" },
    { key: "4-ambientada", label: "Ambientada" },
  ];
}

export const FURNITURE_BASE_SLOT = "1-moveis-fundo-branco";
export const FURNITURE_AMBIENT_SLOT = "2-moveis-ambientada";

type RobotImage = {
  slot: string; status: string; updatedAt: Date;
  publicUrl?: string | null; refImageUrl?: string | null;
};

export function readyFurnitureBase<T extends Pick<RobotImage, "slot" | "status" | "publicUrl">>(images: T[]): T | null {
  return images.find((image) => image.slot === FURNITURE_BASE_SLOT
    && (image.status === "approved" || image.status === "pending_review" || image.status === "discarded") && image.publicUrl?.trim()) ?? null;
}

export function validImageSlot(setId: ImageSetId, slot: string): boolean {
  return requiredSlotsOf(setId).includes(slot)
    || (setId !== "moveis" && (REFERENCE_SLOTS as readonly string[]).includes(slot));
}

export function pendingRoboSlots(
  setId: ImageSetId, images: RobotImage[], now: number,
  rolesParam?: string | null, slotsParam?: string | null, staleMs = 10 * 60 * 1000,
): string[] {
  const allowed = new Set(roboSlots(setId, rolesParam, slotsParam));
  const base = setId === "moveis" ? readyFurnitureBase(images) : null;
  return enginesOf(setId, "robo").filter((slot) => {
    if (!allowed.has(slot)) return false;
    const image = images.find((item) => item.slot === slot);
    if (setId === "moveis" && slot === FURNITURE_AMBIENT_SLOT) {
      if (!base) return false;
      // Uma ambientada antiga não pode acompanhar uma nova capa. Descarte é
      // decisão explícita do operador e permanece fora da fila.
      if (image && image.status !== "discarded" && image.refImageUrl !== base.publicUrl) return true;
    }
    if (!image || image.status === "rejected" || image.status === "queued") return true;
    return image.status === "generating" && now - image.updatedAt.getTime() >= staleMs;
  });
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
  if (setId === "moveis") {
    const keys = requiredSlotsOf(setId);
    const explicit = String(slotsParam || "").split(",").map((s) => s.trim());
    return explicito ? keys.filter((key) => explicit.includes(key)) : keys;
  }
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
