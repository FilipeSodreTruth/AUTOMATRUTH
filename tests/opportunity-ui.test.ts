import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

describe("interface administrativa de oportunidades", () => {
  const shell = source("components/AppShell.tsx");
  const listPage = source("app/oportunidades/page.tsx");
  const detailPage = source("app/oportunidades/[id]/page.tsx");
  const sourcingPage = source("app/sourcing/page.tsx");
  const workbench = source("components/opportunities/OpportunityWorkbench.tsx");
  const results = source("components/opportunities/OpportunityResultsTable.tsx");
  const detail = source("components/opportunities/OpportunityItemDetail.tsx");
  const ui = [listPage, detailPage, workbench, results, detail].join("\n");

  it("mantem a analise de sourcing existente e adiciona oportunidades como secao separada", () => {
    expect(shell).toContain('href: "/oportunidades"');
    expect(shell).toContain('href: "/sourcing"');
    expect(sourcingPage).toContain("<SourcingWorkbench />");
  });

  it("oferece os cinco filtros e as colunas auditaveis sem score", () => {
    for (const label of [
      "Investigar primeiro",
      "Testar lote pequeno",
      "Pedir mais informações",
      "Não priorizar agora",
      "Análise inconclusiva"
    ]) expect(results).toContain(label);
    for (const column of [
      "Produto", "Demanda", "Concorrência", "Preço observado",
      "Confiança", "Decisão", "Progresso / pendência"
    ]) expect(results).toContain(column);
    expect(ui.toLowerCase()).not.toContain("score de atratividade");
  });

  it("cobre upload, amostra de 30, confirmação de fotos e ações reais", () => {
    expect(workbench).toContain('/api/opportunities/studies');
    expect(workbench).toContain('accept=".csv,text/csv"');
    expect(workbench).toContain('accept="application/pdf,.pdf"');
    expect(workbench).toContain("Manifesto da amostra de 30");
    expect(workbench).toContain("Fotos confirmadas");
    expect(ui).toContain("Executar pesquisa");
    expect(ui).not.toContain("Abrir captura");
    expect(ui).toContain("Revisar comparáveis");
    expect(ui).toContain("Dados brutos");
  });

  it("detalha proveniência sem misturar fatos e observações", () => {
    for (const label of [
      "Fatos do catálogo", "Observações da foto", "Perfil pesquisado",
      "Justificativas", "Evidência oficial", "Fonte", "Capturada em",
      "Incluídos", "Excluídos", "Pendentes", "Próxima ação"
    ]) expect(detail).toContain(label);
  });

  it("bloqueia páginas sem acesso e mantém escopo do projeto", () => {
    for (const page of [listPage, detailPage]) {
      expect(page).toContain("<AppShell role={user.role}>");
      expect(page).toContain("notFound()");
      expect(page).toContain("getCurrentProject(user)");
      expect(page).toContain('if (!project) redirect("/projects")');
      expect(page).toContain("projectId: project.id");
      expect(page).not.toContain("rawPayload: true");
      expect(page).not.toContain("rawData: true");
    }
    // Varredura: interno com acesso ao projeto (getCurrentProject valida
    // dono/colaborador/admin) e a rodada e do PROJETO, nao de quem importou.
    expect(listPage).toContain("isCliente(user)");
    expect(listPage).not.toContain("userId: user.id");
    // Estudo de catalogo: segue admin-only e escopado ao criador.
    expect(detailPage).toContain("isAdmin(user)");
    expect(detailPage).toContain("userId: user.id");
  });

  it("usa os componentes e affordances acessíveis existentes", () => {
    expect(ui).toContain("<Panel");
    expect(ui).toContain("<Chip");
    expect(ui).toContain("focus-ring");
    expect(ui).toMatch(/<button[\s\S]*type="button"/);
    expect(ui).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
