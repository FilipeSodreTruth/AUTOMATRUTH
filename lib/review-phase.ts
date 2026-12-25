// Parte pura da revisao: usada pelo servidor, pela tela e pelo teste.
// A etapa "Aprovacao do cliente" do CRM fica de fora de proposito: la ela vem
// depois das plataformas e pularia a montagem das lojas.
export type Phase = "vazio" | "cadastro" | "revisao" | "ajustes" | "aprovado" | "cliente_ajustes" | "cliente_aprovado";

export const PHASE_LABEL: Record<Phase, string> = {
  vazio: "Sem produtos",
  cadastro: "Cadastro em andamento",
  revisao: "Aguardando o gestor",
  ajustes: "Ajustes pedidos pelo gestor",
  aprovado: "Aprovado internamente, aguardando o cliente",
  cliente_ajustes: "Ajustes pedidos pelo cliente",
  cliente_aprovado: "Aprovado pelo cliente"
};

export const TARGET_LABEL: Record<string, string> = { titulo: "Título", descricao: "Descrição", foto: "Foto", geral: "Geral" };

export type ReviewNoteView = {
  id: string; productId: string; origin: string; target: string; photoUrl: string | null;
  text: string; author: string; createdAt: string; resolved: boolean;
};

export type ReviewState = {
  total: number; finalized: number; openNotes: number;
  stage: string | null; stageAt: Date | null; lastFinalizedAt: Date | null;
};

export function reviewPhase(s: ReviewState): Phase {
  if (!s.total) return "vazio";
  const incomplete = s.finalized < s.total;
  const returned = s.stage === "ajustes" || s.stage === "cliente_ajustes";
  // Refazer uma foto tira o produto de "finalizado": continua sendo ajuste.
  if (returned && (incomplete || s.openNotes)) return s.stage as Phase;
  if (incomplete) return "cadastro";
  if (returned || !s.stage) return "revisao";
  // Texto ou foto aprovados DEPOIS da decisao: o que o gestor viu ja nao e o que esta la.
  // ponytail: texto editado sem reaprovar e foto propria trocada nao tem data; se
  // virar problema, zerar reviewStage nessas rotas.
  if (s.stageAt && s.lastFinalizedAt && s.lastFinalizedAt > s.stageAt) return "revisao";
  return s.stage as Phase;
}
