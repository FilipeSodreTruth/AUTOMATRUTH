import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { verifyToken } = vi.hoisted(() => ({ verifyToken: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({ verifyToken }));

const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: projectFindUnique } } }));

import { GET } from "@/app/api/images/robot-installer/route";

const pedir = (token?: string) =>
  GET(new NextRequest(`https://app.test/api/images/robot-installer${token ? `?token=${token}` : ""}`));

beforeEach(() => {
  verifyToken.mockReset();
  projectFindUnique.mockReset();
  verifyToken.mockResolvedValue({ scope: "robot", projectId: "proj-1" });
  projectFindUnique.mockResolvedValue({ name: "Shop do Pijama" });
});

// O token da linha de instalacao ja diz QUAL projeto e. Sem isto o atalho saia
// sempre com o mesmo nome e o usuario tinha que duplicar e renomear na mao pra
// ter um robo por projeto.
describe("GET /api/images/robot-installer", () => {
  it("injeta o nome do projeto como AUTOMATRUTH_PERFIL", async () => {
    const corpo = await (await pedir("tok")).text();
    expect(corpo).toContain(`AUTOMATRUTH_PERFIL='Shop do Pijama'; fi`);
  });

  it("a injecao entra logo apos o shebang, antes do set -euo pipefail", async () => {
    const linhas = (await (await pedir("tok")).text()).split("\n");
    expect(linhas[0]).toMatch(/^#!/);
    expect(linhas[1]).toContain("AUTOMATRUTH_PERFIL");
    expect(linhas.findIndex((l) => l.includes("set -euo pipefail"))).toBeGreaterThan(1);
  });

  // Só define quando o chamador nao passou nada.
  it("nao sobrescreve um perfil passado pelo chamador", async () => {
    const corpo = await (await pedir("tok")).text();
    expect(corpo).toContain(`if [ -z "\${AUTOMATRUTH_PERFIL:-}" ]; then`);
  });

  // `: "\${VAR:='x'}"` parece certo e nao e: dentro de aspas duplas as aspas
  // simples entram LITERAIS no valor e o atalho vira "Robô de Fotos - 'X'.command".
  it("nao usa a forma := entre aspas duplas (aspas virariam parte do nome)", async () => {
    const corpo = await (await pedir("tok")).text();
    expect(corpo).not.toContain(`: "\${AUTOMATRUTH_PERFIL:=`);
  });

  it("escapa aspas simples do nome do projeto", async () => {
    projectFindUnique.mockResolvedValue({ name: "Loja d'Agua" });
    const corpo = await (await pedir("tok")).text();
    expect(corpo).toContain(`'Loja d'\\''Agua'`);
  });

  // Nome de projeto vira NOME DE ARQUIVO na Mesa.
  it("tira barra e dois-pontos do nome", async () => {
    projectFindUnique.mockResolvedValue({ name: "Pet/City: Verão" });
    const corpo = await (await pedir("tok")).text();
    expect(corpo).toContain("'Pet-City- Verão'");
  });

  it("sem token valido serve o instalador padrao, sem quebrar", async () => {
    verifyToken.mockResolvedValue(null);
    const res = await pedir();
    const corpo = await res.text();
    expect(res.status).toBe(200);
    expect(corpo).not.toContain("AUTOMATRUTH_PERFIL=");
    expect(corpo.split("\n")[0]).toMatch(/^#!/);
  });

  it("exige a conta corporativa somente para Móveis de operadores", async () => {
    projectFindUnique.mockResolvedValue({name:"Móveis",imageSet:"moveis",owner:{clientAccountId:null}});
    expect(await (await pedir("tok")).text()).toContain("export AUTOMATRUTH_REQUIRED_CODEX_EMAIL='contas.truthcommerce@gmail.com'");
    projectFindUnique.mockResolvedValue({name:"Roupa",imageSet:"roupa",owner:{clientAccountId:null}});
    expect(await (await pedir("tok")).text()).not.toContain("export AUTOMATRUTH_REQUIRED_CODEX_EMAIL=");
    projectFindUnique.mockResolvedValue({name:"Cliente",imageSet:"moveis",owner:{clientAccountId:"client"}});
    expect(await (await pedir("tok")).text()).not.toContain("export AUTOMATRUTH_REQUIRED_CODEX_EMAIL=");
  });

  it("token que explode na verificacao nao derruba a rota", async () => {
    verifyToken.mockRejectedValue(new Error("token podre"));
    const res = await pedir("tok");
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("AUTOMATRUTH_PERFIL=");
  });
});
