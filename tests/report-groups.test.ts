import { describe, it, expect } from "vitest";
import { resolveGroups, tallyByGroup, GROUP_NAMES, SEM_GRUPO } from "@/lib/report-groups";
import type { FinalizedProduct } from "@/lib/product-report";

const USERS = [
  { email: "pedro@x.com", name: "Pedro" }, // Baguais
  { email: "kirsch@x.com", name: "Kirsch" }, // Baguais
  { email: "sofre@x.com", name: "Sofré" }, // Alpha (acento)
  { email: "lacerda@x.com", name: "joao larcerda" }, // Alpha (sem acento/caixa)
  { email: "vitor@x.com", name: "Vitor" }, // Diretoria
  { email: "lucas@x.com", name: "Lucas Suporte" }, // Suporte
  { email: "fulano@x.com", name: "Fulano" } // sem grupo
];

function fin(email: string): FinalizedProduct {
  return {
    id: email,
    projectId: "p",
    projectName: "P",
    createdAt: new Date(0),
    workStartedAt: new Date(0),
    finalizedAt: new Date(0),
    processingMs: 0,
    creditedEmail: email
  };
}

describe("resolveGroups", () => {
  it("casa por nome ignorando acento e caixa", () => {
    const { emailToGroup, groupToEmails } = resolveGroups(USERS);
    expect(emailToGroup.get("pedro@x.com")).toBe("Baguais");
    expect(emailToGroup.get("sofre@x.com")).toBe("Alpha");
    expect(emailToGroup.get("lacerda@x.com")).toBe("Alpha"); // "joao larcerda" casou com "João Larcerda"
    expect(emailToGroup.get("vitor@x.com")).toBe("Diretoria");
    expect(emailToGroup.get("lucas@x.com")).toBe("Suporte");
    expect(emailToGroup.has("fulano@x.com")).toBe(false); // fora de qualquer grupo
    expect(groupToEmails.get("Baguais")).toEqual(["pedro@x.com", "kirsch@x.com"]);
  });
});

describe("tallyByGroup", () => {
  it("soma por grupo, inclui os 4 sempre e Sem grupo quando houver", () => {
    const { emailToGroup } = resolveGroups(USERS);
    const finalized = [fin("pedro@x.com"), fin("pedro@x.com"), fin("sofre@x.com"), fin("fulano@x.com"), fin("(sem dono)")];
    const rows = tallyByGroup(finalized, emailToGroup);
    const map = new Map(rows.map((r) => [r.group, r.finalized]));
    expect(map.get("Baguais")).toBe(2);
    expect(map.get("Alpha")).toBe(1);
    expect(map.get("Diretoria")).toBe(0); // zerado mas presente
    expect(map.get("Suporte")).toBe(0);
    expect(map.get(SEM_GRUPO)).toBe(2); // fulano (sem grupo) + (sem dono)
    // os 4 grupos sempre aparecem
    for (const g of GROUP_NAMES) expect(map.has(g)).toBe(true);
  });
});
