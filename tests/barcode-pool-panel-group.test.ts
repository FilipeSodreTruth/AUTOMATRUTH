import { describe, expect, it } from "vitest";
import { groupByProject, type BarcodeAssignedRow } from "@/components/BarcodePoolPanel";

function row(overrides: Partial<BarcodeAssignedRow>): BarcodeAssignedRow {
  return {
    id: "row-1",
    code: "7891234500001",
    projectId: null,
    projectName: null,
    productSku: null,
    userEmail: "user@example.com",
    assignedAt: "2026-08-14T10:00:00.000Z",
    ...overrides
  };
}

describe("groupByProject", () => {
  it("agrupa atribuicoes normais pelo projectId (produto interno)", () => {
    const rows = [
      row({ id: "r1", projectId: "project-1", projectName: "Projeto X", productSku: "SKU-1" }),
      row({ id: "r2", projectId: "project-1", projectName: "Projeto X", productSku: "SKU-2" })
    ];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ projectId: "project-1", projectName: "Projeto X" });
    expect(groups[0].rows).toHaveLength(2);
  });

  it("retiradas externas (sem projectId) agrupam pelo nome do projeto digitado, um grupo por nome", () => {
    const rows = [
      row({ id: "r1", projectId: null, projectName: "Loja Externa A", productSku: null }),
      row({ id: "r2", projectId: null, projectName: "Loja Externa A", productSku: null }),
      row({ id: "r3", projectId: null, projectName: "Loja Externa B", productSku: null })
    ];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(2);
    const a = groups.find((g) => g.projectName === "Loja Externa A");
    const b = groups.find((g) => g.projectName === "Loja Externa B");
    expect(a?.rows).toHaveLength(2);
    expect(b?.rows).toHaveLength(1);
  });

  it("sem projectId nem projectName cai em sem-projeto", () => {
    const rows = [row({ id: "r1", projectId: null, projectName: null })];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].projectName).toBe("(sem projeto)");
  });

  it("cada grupo carrega a mesma key usada no agrupamento, e duas retiradas externas com nomes diferentes tem keys diferentes", () => {
    // Bug real: o loop de renderizacao derivava a propria key so de projectId
    // (sempre null em retirada externa), entao dois grupos externos distintos
    // colidiam na mesma key "sem-projeto" (key duplicada no React + expand
    // compartilhado entre grupos). O grupo agora carrega sua propria `key`
    // pra quem renderiza nunca precisar re-derivar isso.
    const rows = [
      row({ id: "r1", projectId: null, projectName: "Loja Externa A" }),
      row({ id: "r2", projectId: null, projectName: "Loja Externa B" })
    ];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(typeof group.key).toBe("string");
      expect(group.key.length).toBeGreaterThan(0);
    }
    const a = groups.find((g) => g.projectName === "Loja Externa A");
    const b = groups.find((g) => g.projectName === "Loja Externa B");
    expect(a?.key).toBeDefined();
    expect(b?.key).toBeDefined();
    expect(a?.key).not.toBe(b?.key);
  });
});
