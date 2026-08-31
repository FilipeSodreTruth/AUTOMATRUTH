export type ErpConnectionAccess = {
  role: string;
  isProjectOwner: boolean;
};

// A verificacao de acesso ao projeto acontece antes desta politica. Aqui
// decidimos apenas quem pode alterar credenciais e controlar a conexao ERP.
export function canManageErpConnection(input: ErpConnectionAccess): boolean {
  return input.isProjectOwner || input.role === "admin" || input.role === "operador";
}
