// Convencoes do repo que antes eram so texto.
// Catraca: DIVIDA lista o que ja violava a regra quando a trava nasceu. So pode
// diminuir - corrigiu, baixe o numero; codigo novo nao entra na lista.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { PATCH_NOTES } from "@/lib/patch-notes";
import { middleware } from "@/middleware";

const listar = (dir: string, re: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listar(join(dir, e.name), re) : re.test(e.name) ? [join(dir, e.name)] : []
  );
const ler = (arquivo: string) => readFileSync(arquivo, "utf8");
const semComentario = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, "")).replace(/(^|[^:])\/\/.*$/gm, "$1");

const telas = ["app", "components"].flatMap((d) => listar(d, /\.tsx$/));
const codigo = ["app", "components", "lib"].flatMap((d) => listar(d, /\.tsx?$/));

/** Conta achados por arquivo e compara com a divida conhecida. */
function catraca(arquivos: string[], achar: (fonte: string, arquivo: string) => string[], divida: Record<string, number>, regra: string) {
  const novos = arquivos.flatMap((a) => {
    const achados = achar(ler(a), a);
    return achados.length > (divida[a] ?? 0) ? [`${a} (${achados.length}, limite ${divida[a] ?? 0}): ${achados.slice(0, 3).join(" | ")}`] : [];
  });
  expect(novos, regra).toEqual([]);
}
const linhas = (re: RegExp) => (fonte: string) =>
  semComentario(fonte).split("\n").flatMap((l, i) => (re.test(l) ? [`L${i + 1} ${l.trim().slice(0, 80)}`] : []));

describe("tela", () => {
  it("cor so pelas variaveis de app/globals.css (var(--ink), var(--panel)...)", () => {
    const familias = "gray|zinc|slate|neutral|stone|green|emerald|lime|red|rose|amber|yellow|blue|sky|cyan|indigo|violet|purple|orange|teal|fuchsia|pink";
    const cor = new RegExp(
      [
        `\\b(?:bg|text|border|ring|divide|from|to|via|fill|stroke|outline|shadow)-(?:(?:${familias})-\\d{2,3}|white|black)\\b`,
        "#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\\b",
        "\\b(?:rgb|hsl)a?\\(\\s*\\d",
        ":\\s*[\"'`](?:white|black)[\"'`]",
        "var\\(--glow\\)|hud-(?:pulse|scan)"
      ].join("|")
    );
    catraca(telas, linhas(cor), { "app/portal/Catalog.tsx": 5, "components/PortalShare.tsx": 1 }, "use style={{ color: \"var(--token)\" }}");
  });

  it("texto visivel em pt-BR com acento", () => {
    const semAcento =
      /\b(precificacao|decisao|decisoes|revisao|revisoes|exportacao|importacao|configuracao|configuracoes|variacao|variacoes|descricao|descricoes|edicao|edicoes|titulo|titulos|preco|precos|proximo|proxima|nao|voce|estao|serao|automatica|automatico|historico|numero|codigo|botao|acao|acoes|atencao|conexao|conexoes|padrao|pagina|paginas|analise|analises|relatorio|relatorios|usuario|usuarios|necessario|obrigatorio|disponivel|indisponivel|invalido|ultima|ultimo|catalogo|catalogos|mao)\b/i;
    const achar = (fonte: string) =>
      [...semComentario(fonte).matchAll(/>([^<>{}]+)</g), ...semComentario(fonte).matchAll(/(?:title|placeholder|aria-label|alt|label)=\{?["'`]([^"'`]+)["'`]/g)]
        .map((m) => m[1].replace(/\$\{[^}]*\}|\\n/g, " ").trim())
        .filter((t) => t !== t.toUpperCase() && !/;|===|=>|\bconst\b|\breturn\b/.test(t) && semAcento.test(t));
    catraca(telas, achar, {
      "components/PricingCompetitorSetPanel.tsx": 3,
      "components/PricingDecisionTable.tsx": 1,
      "components/opportunities/PdfPhotoCropper.tsx": 2
    }, "acentue o texto que o usuario le");
  });

  it("titulo de pagina (<h1>) em font-serif", () => {
    const h1 = (fonte: string) => (semComentario(fonte).match(/<h1[\s\S]*?>/g) ?? []).filter((t) => !t.includes("font-serif"));
    catraca(listar("app", /\.tsx$/), h1, {
      "app/products/(lista)/page.tsx": 1, "app/assistente/page.tsx": 1, "app/vitrine/[key]/Login.tsx": 1
    }, "titulo de pagina usa font-serif");
  });

  it("contraste AA (4,5:1) do texto nos dois temas", () => {
    const css = ler("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const corte = css.indexOf('[data-theme="light"]');
    const claro = css.slice(corte, css.indexOf("}", corte));
    const luz = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const [tema, bloco] of [["claro", claro], ["escuro", css.replace(claro, "")]]) {
      const cor = (nome: string) => bloco.match(new RegExp(`--${nome}:\\s*(#[0-9a-fA-F]{6})`))![1];
      for (const texto of ["ink", "muted", "accent", "ok", "warn", "info", "danger"]) {
        for (const fundo of ["bg", "panel"]) {
          const [a, b] = [luz(cor(texto)), luz(cor(fundo))].sort((x, y) => y - x);
          expect((a + 0.05) / (b + 0.05), `${tema}: --${texto} sobre --${fundo}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("API", () => {
  it("resposta de erro leva ok: false junto de error", () => {
    const achar = (fonte: string, arquivo: string) => {
      const achados: string[] = [];
      const visitar = (n: ts.Node) => {
        if (ts.isCallExpression(n) && /Response\.json$/.test(n.expression.getText()) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
          const chaves = n.arguments[0].properties.map((p) => p.name?.getText() ?? "...");
          if (chaves.includes("error") && !chaves.includes("ok") && !chaves.includes("...")) achados.push(n.getText().slice(0, 80));
        }
        ts.forEachChild(n, visitar);
      };
      visitar(ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, true));
      return achados;
    };
    catraca(listar("app/api", /^route\.ts$/), achar, {
      "app/api/admin/assistant-spend/policy/route.ts": 5, "app/api/admin/assistant-spend/route.ts": 4,
      "app/api/assistant/bling-mcp/callback/route.ts": 1, "app/api/assistant/bling-mcp/route.ts": 1,
      "app/api/assistant/bling-readonly/callback/route.ts": 1, "app/api/candidates/[id]/images/[index]/route.ts": 3,
      "app/api/products/[id]/own-images/[index]/route.ts": 5
    }, "devolva { ok: false, error }");
  });

  it("rota de cron passa pelo middleware sem cookie e se protege com CRON_SECRET", async () => {
    process.env.AUTH_SECRET ||= "teste";
    for (const arquivo of listar("app/api/cron", /^route\.ts$/)) {
      const caminho = `/${arquivo.slice("app/".length, -"/route.ts".length)}`;
      const resposta = await middleware(new NextRequest(`http://localhost${caminho}`));
      expect(resposta.status, `${caminho}: inclua em PUBLIC_PATHS (middleware.ts), senao o cron nunca roda`).toBe(200);
      expect(ler(arquivo), `${caminho}: valide Authorization: Bearer CRON_SECRET`).toContain("CRON_SECRET");
    }
  });

  it("rota nova de precificacao decide o que a conta cliente pode", () => {
    // ensureProjectAccess libera o cliente no projeto DELE; as telas de preco
    // redirecionam, mas estas rotas ainda respondem se chamadas direto.
    const semPapel = (fonte: string) => (/getSessionUser/.test(fonte) && !/isCliente|isAdmin/.test(fonte) ? ["sem isCliente/isAdmin"] : []);
    const divida = [
      "app/api/pricing/approvals/route.ts", "app/api/pricing/approvals/[id]/route.ts", "app/api/pricing/history/route.ts",
      "app/api/pricing/results/[id]/category/route.ts", "app/api/pricing/results/[id]/cost/route.ts",
      "app/api/projects/[id]/bling-prices/preview/route.ts", "app/api/projects/[id]/bling-prices/push/route.ts",
      "app/api/projects/[id]/bling-stores/route.ts", "app/api/projects/[id]/marketplace-config/route.ts",
      "app/api/projects/[id]/marketplace-config/[marketplace]/route.ts", "app/api/projects/[id]/pricing-sheet/route.ts",
      "app/api/products/[id]/pricing-listing-type/route.ts"
    ];
    const rotas = listar("app/api", /^route\.ts$/).filter((a) => /pric(ing|es?)|marketplace-config|bling-stores/.test(a));
    catraca(rotas, semPapel, Object.fromEntries(divida.map((a) => [a, 1])), "cheque isCliente(user) e devolva 403");
  });
});

describe("dados", () => {
  // A contabilidade sobrevive a exclusao de produto, projeto e usuario.
  const LEDGERS = ["CreditConsumption", "PaidImageLog", "AuditLog", "DeletedProductLog"];

  it("ledger nao tem relacao com outras tabelas", () => {
    const schema = ler("prisma/schema.prisma");
    for (const nome of LEDGERS) {
      const modelo = schema.match(new RegExp(`^model ${nome} \\{[\\s\\S]*?^\\}`, "m"))![0];
      expect(modelo, `${nome}: guarde id e nome copiados, sem @relation`).not.toContain("@relation");
    }
  });

  it("ledger e so de insercao", () => {
    const nomes = LEDGERS.map((n) => n[0].toLowerCase() + n.slice(1)).join("|");
    catraca(codigo, linhas(new RegExp(`\\.(?:${nomes})\\.(?:update|delete|upsert)`)), {}, "ledger e append-only");
  });

  it("anuncio do ML nao confirmado nao vira dado do produto", () => {
    // Quem usa o primeiro candidato hoje: telas de consulta e a proposta de
    // enriquecimento, em que o operador aceita campo a campo antes de gravar.
    catraca(codigo, linhas(/andidates\??\.?\[0\]/), {
      "app/products/[id]/page.tsx": 1, "app/api/products/[id]/market/route.ts": 1, "app/api/products/[id]/seo/route.ts": 1,
      "components/products/ProductsWorklist.tsx": 1, "lib/enrich-product.ts": 1, "lib/curation-engine.ts": 1, "lib/sheet-sync-plan.ts": 3
    }, "use confirmedCandidate() de lib/candidate-media.ts");
  });

  it("gravar a planilha do produto nao apaga edicao simultanea", () => {
    // rawSpreadsheetData e um JSON inteiro: ler, mudar um campo e regravar por id
    // perde o que outro operador salvou no intervalo.
    const regravaCego = (fonte: string) =>
      [...fonte.matchAll(/\.productReview\.update\(\{[\s\S]{0,900}/g)].map((m) => m[0].split(/\n\s*\}\);/)[0]).filter((t) => t.includes("rawSpreadsheetData"));
    catraca(codigo, regravaCego, {
      "app/api/products/[id]/cost/route.ts": 1, "app/api/pricing/results/[id]/cost/route.ts": 1,
      "lib/enrich-product.ts": 1, "lib/barcode-assignment.ts": 1, "lib/bling-import.ts": 1
    }, "use updateMany com where { id, rawSpreadsheetData: <valor lido> } e trate count === 0");
  });

  it("foto no Bling so sai pelo caminho que limpa imagensURL antes do update", () => {
    const permitidos = ["lib/bling-api-export.ts", "lib/bling-products.ts", "app/api/export/bling-api/route.ts"];
    catraca(codigo.filter((a) => !permitidos.includes(a)), linhas(/imagensURL|imagens\??\.externas/), {},
      "envie por upsertBlingProduct: o Bling ignora foto nova quando o campo ja tem imagem");
  });
});

describe("texto para agentes", () => {
  it("CLAUDE.md cabe em 1500 bytes: regra nova vira teste, tipo ou comentario ao lado do codigo", () => {
    expect(Buffer.byteLength(ler("CLAUDE.md"))).toBeLessThanOrEqual(1500);
  });

  it("documento citado existe", () => {
    const docs = ["CLAUDE.md", "README.md", "ROBO-IMAGENS.md", ".env.example", ...listar("docs", /\.md$/)];
    const fontes = [...codigo, ...docs, ...listar("scripts", /\.(ts|mjs|cjs)$/), "prisma/schema.prisma", "middleware.ts"];
    const mortos = fontes.flatMap((a) =>
      [...ler(a).matchAll(/(?<![\w/:.-])(?:docs\/[\w./-]+|CLAUDE|HANDOFF|PRODUCT|README|ROBO-IMAGENS)\.md\b/g)]
        .filter((m) => !existsSync(m[0])).map((m) => `${a}: ${m[0]}`));
    // Citacoes ao historico no git, nao a arquivo do repo.
    expect(mortos.filter((m) => !/^(README\.md|docs\/pendencias\.md): HANDOFF\.md$/.test(m))).toEqual([]);
  });
});

describe("deploy e novidades", () => {
  it("container nao roda migration no boot", () => {
    for (const arquivo of ["Dockerfile", "Dockerfile.worker"]) {
      const boot = ler(arquivo).split("\n").filter((l) => /^(CMD|ENTRYPOINT)/.test(l)).join("\n");
      expect(boot).not.toMatch(/migrate/);
    }
    expect(JSON.parse(ler("package.json")).scripts.start).not.toMatch(/migrate/);
  });

  it("novidades em ordem, da mais recente para a mais antiga", () => {
    const datas = PATCH_NOTES.map((n) => n.date);
    for (const nota of PATCH_NOTES) {
      expect(nota.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(nota.title.trim() && nota.description.trim()).toBeTruthy();
    }
    expect(datas).toEqual([...datas].sort().reverse());
  });
});
