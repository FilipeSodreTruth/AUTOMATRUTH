import {compareProjectCatalog} from "./catalog-comparison";
import {getReadonlyBlingStatus} from "./bling-readonly/auth";
import {createReadonlyBlingTools} from "./bling-readonly/tools";
import {createReadonlyProductReader,lookupReadonlyProducts,projectReadonlyProduct} from "./bling-readonly/products";
import { countOfficialProducts } from "./bling-mcp/count";
import { createOfficialBlingMcp } from "./bling-mcp/client";
import { createOfficialProductReader, lookupOfficialProducts, projectOfficialProduct } from "./bling-mcp/products";
import { getOfficialBlingStatus } from "./bling-mcp/auth";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { blingFetch } from "@/lib/bling-client";
import { countCatalogWithContext } from "./catalog-context";
import type { AssistantContext } from "./access";
export type { AssistantContext } from "./access";
export type AssistantProduct = {
  id: string;
  source: "local" | "bling";
  sku: string | null;
  gtin: string | null;
  name: string;
  status?: string;
  url?: string;
  fields?: Record<string, unknown>;
};
export type ProductLookup = {
  scope?: string;
  connection?: "bling_official" | "bling_readonly";
  products: AssistantProduct[];
  complete: boolean;
  checkedAt: string;
  error?: string;
};
const text = z.string().trim().min(1).max(200);
const lookupSchema = z
  .object({
    source: z.enum(["local", "bling"]),
    sku: text.optional(),
    gtin: text.optional(),
    name: text.optional(),
  })
  .strict();
const schemas = {
  compare_project_catalog: z.object({}).strict(),
  project_summary: z.object({}).strict(),
  count_products: z
    .object({
      source: z.enum(["local", "bling"]),
      status: z
        .enum(["current", "all", "active", "inactive", "excluded"])
        .optional(),
      kind: z
        .enum(["products", "all", "simple", "parents", "variations"])
        .optional(),
    })
    .strict(),
  search_products: lookupSchema,
  get_product: z
    .object({ id: text, source: z.enum(["local", "bling"]).default("local") })
    .strict(),
  get_product_errors: z.object({ id: text }).strict(),
  get_comparison_result: z.object({ runId: text }).strict(),
};
const toolDescriptions: Record<keyof typeof schemas, string> = {
  compare_project_catalog: "Compara autonomamente todos os SKUs locais deste projeto com a conta Bling conectada. Retorna presentes, ausentes confirmados, somente excluídos, ambíguos e não verificados, sem planilha ou buscas individuais. Use para perguntar quais produtos locais faltam no Bling.",
  project_summary:
    "Resumo do projeto selecionado, quantidade de produtos LOCAIS e conexão com o Bling. A quantidade local não é o total do catálogo da conta Bling. Nome da empresa ausente não impede consultas.",
  count_products:
    "Conta produtos no escopo escolhido e também retorna contexto por situação (current=Últimos incluídos, excluded=excluídos, all=todos os estados INCLUINDO excluídos), mantendo o mesmo tipo. Use esses recortes medidos para explicar divergências; não confunda um total amplo com a listagem atual. Sem intenção específica, padrão Bling: current/products, igual à tela Produtos; os excluídos continuam disponíveis no contexto. Escolha status conforme a pergunta; active/inactive são filtros próprios, diferentes de current. kind=products conta simples e pais sem filhas; all inclui todos os tipos e variações; variations só filhas; parents só pais; simple só simples. Sem variações individuais não significa somente produtos simples: inclui pais. source=local conta registros do projeto, sem filtros do Bling. Não deduza totais de buscas, não some escopos diferentes e não trate recorte incompleto como zero.",
  search_products:
    "Busca produtos por SKU exato, GTIN ou nome no projeto local ou na conta Bling. Use para encontrar itens e conferir campos, NÃO para totais: use count_products. Uma lista incompleta não prova ausência nem representa a quantidade total do catálogo.",
  get_product:
    "Consulta os campos disponíveis de um produto pelo ID e origem local ou bling. Não altera o cadastro.",
  get_product_errors:
    "Consulta erros registrados do produto local deste projeto, com detalhes seguros e data. Use o ID retornado na busca local.",
  get_comparison_result:
    "Consulta o resultado de uma conferência de planilha já realizada por este operador neste projeto.",
};
export const READ_TOOL_DEFINITIONS = Object.entries(schemas).map(
  ([name, schema]) => ({
    name,
    description: toolDescriptions[name as keyof typeof schemas],
    inputSchema: z.toJSONSchema(schema),
  }),
);
const normalizeGtin = (value: string) => value.replace(/[\s.\-]/g, "");
function validBlingProduct(value: any): boolean {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      /\d/.test(String(value.id)) &&
      /^\d{1,30}$/.test(String(value.id)) &&
      typeof value.nome === "string",
  );
}
const select = {
  id: true,
  sku: true,
  gtin: true,
  originalName: true,
  status: true,
  brand: true,
  ncm: true,
  price: true,
  cost: true,
  stock: true,
} as const;
// Explicit projection: credential/raw response columns never enter tool results.
function localProduct(p: any): AssistantProduct {
  return {
    id: p.id,
    source: "local",
    sku: p.sku ?? null,
    gtin: p.gtin ?? null,
    name: p.originalName,
    status: p.status,
    url: `/products/${encodeURIComponent(p.id)}`,
    fields: {
      brand: p.brand ?? null,
      ncm: p.ncm ?? null,
      price: p.price ?? null,
      cost: p.cost ?? null,
      stock: p.stock ?? null,
    },
  };
}
function blingProduct(p: any): AssistantProduct {
  return {
    id: String(p.id),
    source: "bling",
    sku: typeof p.codigo === "string" ? p.codigo : null,
    gtin: typeof p.gtin === "string" ? p.gtin : null,
    name: typeof p.nome === "string" ? p.nome : "",
    ...(typeof p.situacao === "string" ? { status: p.situacao } : {}),
    fields: { price: typeof p.preco === "number" ? p.preco : null },
  };
}
export async function lookupProducts(
  context: AssistantContext,
  input: z.input<typeof lookupSchema>,
  options: { signal?: AbortSignal } = {},
): Promise<ProductLookup> {
  const args = lookupSchema.parse(input);
  const checkedAt = new Date().toISOString();
  if(args.source === "bling" && (await getReadonlyBlingStatus(context)).configured) return lookupReadonlyProducts(context,args,options);
  if (args.source === "bling" && await hasOfficialConnection(context)) {
    let session:Awaited<ReturnType<typeof createOfficialBlingMcp>>=null;
    try {
      session=await createOfficialBlingMcp(context,options);
      const reader=session&&createOfficialProductReader(session,options);
      if(!reader)throw new Error('unsupported');
      return await lookupOfficialProducts(reader,args,options);
    }catch{return {products:[],complete:false,checkedAt,connection:"bling_official",error:"A consulta MCP oficial está indisponível ou seu contrato é incompatível. A conta REST não foi consultada."};}
    finally{await session?.close().catch(()=>{});}
  }
  try {
    options.signal?.throwIfAborted();
    if (args.source === "local") {
      const rows = await prisma.productReview.findMany({
        where: {
          projectId: context.projectId,
          ...(args.sku ? { sku: args.sku } : {}),
          ...(args.gtin ? { gtin: { not: null } } : {}),
          ...(args.name
            ? {
                originalName: {
                  contains: args.name,
                  mode: "insensitive" as const,
                },
              }
            : {}),
        },
        select,
        orderBy: { id: "asc" },
        take: 101,
      });
      options.signal?.throwIfAborted();
      return {
        products: rows
          .slice(0, 100)
          .filter(
            (row) =>
              !args.gtin ||
              (typeof row.gtin === "string" &&
                normalizeGtin(row.gtin) === normalizeGtin(args.gtin)),
          )
          .map(localProduct),
        complete: rows.length <= 100,
        checkedAt,
      };
    }
    const products: AssistantProduct[] = [];
    const seen = new Set<string>();
    let detailReads = 0;
    let detailsComplete = true;
    for (let page = 1; page <= 5; page++) {
      options.signal?.throwIfAborted();
      const res = await blingFetch<{ data?: unknown }>(
        "/produtos",
        {
          method: "GET",
          timeoutMs: 3000,
          retry: false,
          query: {
            pagina: page,
            limite: 100,
            criterio: 5,
            ...(args.sku ? { "codigos[]": args.sku } : {}),
            ...(args.gtin ? { "gtins[]": normalizeGtin(args.gtin) } : {}),
            ...(args.name ? { nome: args.name } : {}),
          },
        },
        context.projectId,
      );
      options.signal?.throwIfAborted();
      if (!res.ok || !Array.isArray(res.body?.data))
        return {
          products,
          complete: false,
          checkedAt,
          error: "Consulta ao Bling indisponível.",
        };
      for (const raw of res.body.data) {
        if (!validBlingProduct(raw)) {
          detailsComplete = false;
          continue;
        }
        let product = blingProduct(raw);
        if (args.sku && product.sku === null) {
          detailsComplete = false;
          continue;
        }
        if (args.gtin && product.gtin === null) {
          if (detailReads >= 20 || !/^\d{1,30}$/.test(product.id)) {
            detailsComplete = false;
            continue;
          }
          detailReads++;
          options.signal?.throwIfAborted();
          const detail = await blingFetch<{ data?: any }>(
            `/produtos/${product.id}`,
            { method: "GET", timeoutMs: 3000, retry: false },
            context.projectId,
          );
          options.signal?.throwIfAborted();
          if (
            !detail.ok ||
            !validBlingProduct(detail.body?.data) ||
            String(detail.body.data.id) !== product.id
          ) {
            detailsComplete = false;
            continue;
          }
          product = blingProduct(detail.body.data);
          if (product.gtin === null) {
            detailsComplete = false;
            continue;
          }
        }
        if (
          (args.sku && product.sku !== args.sku) ||
          (args.gtin &&
            (product.gtin === null ||
              normalizeGtin(product.gtin) !== normalizeGtin(args.gtin))) ||
          (args.name &&
            !product.name
              .toLocaleLowerCase()
              .includes(args.name.toLocaleLowerCase()))
        )
          continue;
        if (!seen.has(product.id)) {
          seen.add(product.id);
          products.push(product);
        }
      }
      if (res.body.data.length < 100)
        return {
          products,
          complete: detailsComplete,
          checkedAt,
          ...(!detailsComplete
            ? { error: "Verificação de produtos incompleta." }
            : {}),
        };
    }
    return { products, complete: false, checkedAt };
  } catch {
    return {
      products: [],
      complete: false,
      checkedAt,
      error: "Não foi possível concluir a consulta.",
    };
  }
}
export async function executeReadTool(
  context: AssistantContext,
  name: string,
  args: unknown,
  options: { signal?: AbortSignal } = {},
): Promise<unknown> {
  options.signal?.throwIfAborted();
  if (!Object.hasOwn(schemas, name))
    throw new Error("Ferramenta não permitida.");
  const parsed = schemas[name as keyof typeof schemas].parse(args);
  switch (name) {
    case "compare_project_catalog": return compareProjectCatalog(context, options);
    case "count_products": {
      const input = parsed as {
        source: "local" | "bling";
        status?: "current" | "all" | "active" | "inactive" | "excluded";
        kind?: "products" | "all" | "simple" | "parents" | "variations";
      };
      if (input.source === "local") {
        if (
          (input.status ?? "all") !== "all" ||
          (input.kind ?? "all") !== "all"
        )
          return {
            source: "local",
            total: null,
            complete: false,
            error:
              "Os filtros de situação e tipo são específicos do Bling; consulte o total local sem esses filtros.",
            checkedAt: new Date().toISOString(),
          };
        const total = await prisma.productReview.count({
          where: { projectId: context.projectId },
        });
        options.signal?.throwIfAborted();
        return {
          source: "local",
          total,
          complete: true,
          scope: "Catálogo local do projeto selecionado.",
          checkedAt: new Date().toISOString(),
        };
      }
      if((await getReadonlyBlingStatus(context)).configured){
        const session=await createReadonlyBlingTools(context,options);
        try{if(!session)throw new Error('Conexão indisponível.');const reader=createReadonlyProductReader(session,options);return {...await countCatalogWithContext(context,input,{...options,readPage:(page,criterion,type)=>reader.page(page,criterion,type)}),connection:'bling_readonly'};}
        catch{return {source:'bling',connection:'bling_readonly',total:null,complete:false,checkedAt:new Date().toISOString(),error:'Não foi possível verificar a contagem no aplicativo próprio.'};}
        finally{await session?.close();}
      }
      if (await hasOfficialConnection(context)) {
        let session:Awaited<ReturnType<typeof createOfficialBlingMcp>>=null;
        try{
          session=await createOfficialBlingMcp(context,options);
          const reader=session&&createOfficialProductReader(session,options);
          if(!reader)throw new Error('unsupported');
          return {...await countCatalogWithContext(context,input,{...options,count:(ctx,args,countOptions)=>countOfficialProducts(ctx,args,reader,countOptions)}),connection:"bling_official"};
        }catch{return {source:"bling_official",total:null,complete:false,checkedAt:new Date().toISOString(),error:"Não foi possível verificar a contagem na conta MCP oficial; contrato incompatível ou consulta indisponível."};}
        finally{await session?.close().catch(()=>{});}
      }
      return countCatalogWithContext(context, input, options);
    }
    case "search_products": {
      const result = await lookupProducts(
        context,
        parsed as z.input<typeof lookupSchema>,
        options,
      );
      return {
        ...result,
        source: (parsed as z.input<typeof lookupSchema>).source,
      };
    }
    case "project_summary": {
      const [project, productCount, app] = await Promise.all([
        prisma.project.findFirst({
          where: { id: context.projectId, archivedAt: null, deletedAt: null },
          select: { name: true, description: true },
        }),
        prisma.productReview.count({ where: { projectId: context.projectId } }),
        prisma.projectBlingApp.findUnique({
          where: { projectId: context.projectId },
          select: {
            accountName: true,
            accessToken: true,
            refreshToken: true,
            expiresAt: true,
            clientId: true,
            clientSecret: true,
          },
        }),
      ]);
      options.signal?.throwIfAborted();
      const authorized = Boolean(
        app?.accessToken && app?.refreshToken && app?.expiresAt,
      );
      const canRenew = Boolean(
        app?.refreshToken &&
          ((app?.clientId && app?.clientSecret) ||
            (process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET)),
      );
      const tokenValid = Boolean(
        app?.expiresAt && app.expiresAt.getTime() - Date.now() > 120000,
      );
      const readonly=await getReadonlyBlingStatus(context);
      if(readonly.configured)return {projectId:context.projectId,name:project?.name??null,description:project?.description??null,productCount,localCatalog:{source:'local',total:productCount,scope:'Produtos locais do projeto; não é a contagem Bling.'},bling:{accountName:null,source:'bling_readonly',connected:readonly.connected,needsReconnect:readonly.needsReconnect,note:readonly.connected?'Aplicativo próprio conectado para consultas.':'Aplicativo próprio configurado; conexão de consulta indisponível.'},checkedAt:new Date().toISOString()};
      const official = await getOfficialBlingStatus(context);
      const connected = official.connected || (authorized && (tokenValid || canRenew));
      return {
        projectId: context.projectId,
        name: project?.name ?? null,
        description: project?.description ?? null,
        productCount,
        localCatalog: {
          source: "local",
          total: productCount,
          scope:
            "Produtos do projeto no AutomaTruth; não é a contagem da conta Bling.",
        },
        bling: {
          accountName: official.connected ? null : app?.accountName ?? null,
          officialConnected: official.connected,
          needsReconnect: official.needsReconnect,
          source: official.connected ? "bling_official" : "bling_rest",
          connected,
          note: official.needsReconnect ? "A conexão MCP oficial precisa ser renovada." : official.connected ? "Conta MCP oficial conectada para consultas." : connected
            ? app?.accountName
              ? "Conta conectada para consultas."
              : "Conta conectada para consultas. O nome da empresa não foi disponibilizado; isso não impede consultar seus produtos."
            : authorized
              ? "A credencial de consulta expirou e precisa ser renovada."
              : "Este projeto ainda não tem uma conta Bling conectada.",
        },
        checkedAt: new Date().toISOString(),
      };
    }

    case "get_product": {
      const input = parsed as { id: string; source: "local" | "bling" };
      const checkedAt = new Date().toISOString();
      if (input.source === "bling") {
        if((await getReadonlyBlingStatus(context)).configured){
          let session:Awaited<ReturnType<typeof createReadonlyBlingTools>>=null;
          try{session=await createReadonlyBlingTools(context,options);if(!session)throw new Error('Conexão indisponível.');const reader=createReadonlyProductReader(session,options);return {product:projectReadonlyProduct(await reader.detail(input.id)),complete:true,checkedAt,connection:'bling_readonly'};}
          catch{return {product:null,complete:false,checkedAt,connection:'bling_readonly',error:'Produto indisponível no aplicativo próprio.'};}
          finally{await session?.close();}
        }
        if (await hasOfficialConnection(context)) {
          let session:Awaited<ReturnType<typeof createOfficialBlingMcp>>=null;
          try{
            session=await createOfficialBlingMcp(context,options);
            const reader=session&&createOfficialProductReader(session,options);
            if(!reader)throw new Error('unsupported');
            return {product:projectOfficialProduct(await reader.detail(input.id)),complete:true,checkedAt,connection:"bling_official"};
          }catch{return {product:null,complete:false,checkedAt,connection:"bling_official",error:"Não foi possível verificar o produto na conta MCP oficial."};}
          finally{await session?.close().catch(()=>{});}
        }
        if (!/^\d{1,30}$/.test(input.id))
          throw new Error("Identificador inválido.");
        try {
          options.signal?.throwIfAborted();
          const res = await blingFetch<{ data?: any }>(
            `/produtos/${input.id}`,
            { method: "GET", timeoutMs: 3000, retry: false },
            context.projectId,
          );
          options.signal?.throwIfAborted();
          if (
            !res.ok ||
            !validBlingProduct(res.body?.data) ||
            String(res.body.data.id) !== input.id
          )
            return {
              product: null,
              complete: false,
              checkedAt,
              error: "Consulta ao Bling indisponível.",
            };
          return {
            product: blingProduct(res.body.data),
            complete: true,
            checkedAt,
          };
        } catch {
          return {
            product: null,
            complete: false,
            checkedAt,
            error: "Consulta ao Bling indisponível.",
          };
        }
      }
      const product = await prisma.productReview.findFirst({
        where: { id: input.id, projectId: context.projectId },
        select,
      });
      options.signal?.throwIfAborted();
      return {
        product: product ? localProduct(product) : null,
        complete: true,
        checkedAt,
      };
    }
    case "get_product_errors": {
      const { id } = parsed as { id: string };
      const checkedAt = new Date().toISOString();
      const product = await prisma.productReview.findFirst({
        where: { id, projectId: context.projectId },
        select: { id: true },
      });
      options.signal?.throwIfAborted();
      if (!product) return { errors: [], complete: true, checkedAt };
      const rows = await prisma.webhookLog.findMany({
        where: {
          productReviewId: id,
          productReview: { projectId: context.projectId },
          status: "error",
        },
        select: {
          id: true,
          productReviewId: true,
          status: true,
          type: true,
          statusCode: true,
          createdAt: true,
          error: true,
          response: true,
        },
        orderBy: { createdAt: "desc" },
        take: 51,
      });
      options.signal?.throwIfAborted();
      return {
        errors: rows
          .filter((row) => row.productReviewId === id)
          .slice(0, 50)
          .map((row) => ({
            id: row.id,
            status: row.status,
            type: row.type,
            statusCode: row.statusCode,
            createdAt: row.createdAt,
            message: safeDiagnostic(row.error, row.response),
          })),
        complete: rows.length <= 50,
        checkedAt,
      };
    }
    default:
      throw new Error("Resultado de comparação indisponível.");
  }
}

// Extract only diagnostic text, never arbitrary serialized provider responses.
function safeDiagnostic(error: string | null, response: string | null): string {
  const fragments: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string") fragments.push(value.slice(0, 4000));
  };
  add(error);
  try {
    const body = JSON.parse(response || "null");
    if (body && typeof body === "object") {
      const detail = body.error;
      if (typeof detail === "string") add(detail);
      if (detail && typeof detail === "object") {
        add(detail.message);
        add(detail.description);
        if (Array.isArray(detail.fields))
          for (const field of detail.fields.slice(0, 10)) {
            add(field?.msg);
            add(field?.message);
            add(field?.description);
          }
      }
      add(body.message);
    }
  } catch {
    /* Unstructured response bodies may contain credentials; exclude them. */
  }
  return (
    fragments
      .join(" | ")
      .replace(
        /(?:authorization|token|access[_-]?token|refresh[_-]?token|client[_-]?secret|api[_-]?key|password|senha|cookie)\s*["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|(?:Bearer|Basic)\s+[^\s;,}]+|[^\s;,}]+)/gi,
        "[redigido]",
      )
      .replace(/\b(?:Bearer|Basic)\s+[^\s;,'"}]+/gi, "[redigido]")
      .replace(
        /\b(?:sk-[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,
        "[redigido]",
      )
      .replace(/https?:\/\/[^\s]+/gi, "[URL omitida]")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email omitido]")
      .slice(0, 2000) || "Falha registrada sem diagnóstico seguro."
  );
}

async function hasOfficialConnection(context: AssistantContext) {
 const status=await getOfficialBlingStatus(context);
 return status.connected || status.needsReconnect;
}
