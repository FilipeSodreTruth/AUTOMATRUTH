// Sem autorização explícita para um projeto, nem a consulta nova fica disponível.
export function multiAccess(projectId: string) {
  if (!projectId || process.env.BLING_MULTI_READ_PROJECT !== projectId) return "off";
  return process.env.BLING_MULTI_WRITE_PROJECT === projectId ? "write" : "read";
}
