import { describe, it, expect } from "vitest";
import { navGroupsForRole } from "@/components/AppShell";

describe("navGroupsForRole", () => {
  it("cliente: sem grupo Análises e sem Robô de fotos; mantém Bling/Olist", () => {
    const groups = navGroupsForRole("cliente");
    const labels = groups.flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Robô de fotos");
    expect(labels).not.toContain("Robô de layout (Nuvemshop)");
    expect(groups.find((g) => g.title === "Análises")).toBeUndefined();
    expect(labels).toEqual(expect.arrayContaining(["Projetos", "Importar", "Produtos", "Progresso", "Bling", "Olist"]));
  });
  it("admin: ve tudo, incluindo Clientes", () => {
    const labels = navGroupsForRole("admin").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain("Clientes");
    expect(labels).toContain("Robô de fotos");
    expect(labels).toContain("Robô de layout (Nuvemshop)");
    expect(labels).toContain("Oportunidades");
  });
  it("operador: ve tudo menos Clientes", () => {
    const labels = navGroupsForRole("operador").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Clientes");
    expect(labels).toContain("Análise de produtos");
    expect(labels).toContain("Robô de layout (Nuvemshop)");
    // Oportunidades e de interno (cliente nao ve): operador enxerga a bancada.
    expect(labels).toContain("Oportunidades");
  });
});
