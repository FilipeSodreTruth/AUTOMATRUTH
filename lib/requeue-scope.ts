// Filtro do reenfileiramento de produtos pausados por erro de geracao de imagem.
// Helper puro: o script `scripts/requeue-failed-images.ts` roda um updateMany em
// PRODUCAO com este where, entao a regra de alcance e testada isoladamente.

export type RequeueScope = {
  // Projetos alvo. Vazio = nao alcanca nada (guarda contra updateMany global).
  projectIds: string[];
  // Trecho do erro a casar. null/vazio = qualquer erro (mas nunca "sem erro").
  errorNeedle: string | null;
};

export type RequeueWhere = {
  projectId: { in: string[] };
  imageGenApproved: false;
  imageGenError: { contains: string; mode: "insensitive" } | { not: null };
};

export function buildRequeueWhere(scope: RequeueScope): RequeueWhere {
  const needle = String(scope.errorNeedle ?? "").trim();
  return {
    projectId: { in: scope.projectIds },
    // So produtos PAUSADOS entram.
    imageGenApproved: false,
    // Pausa manual (botao Pausar) grava imageGenError null. Exigir erro presente
    // impede que o reenfileiramento desfaca uma decisao do usuario.
    imageGenError: needle ? { contains: scope.errorNeedle as string, mode: "insensitive" } : { not: null },
  };
}
