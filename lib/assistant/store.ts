import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAssistantAccess, type AssistantContext } from "./access";
import { AssistantHttpError, requestKey } from "./http";
import { runAssistantTurn, resolveAssistantModel } from "./agent";
import { assistantAccounting } from "./spend";
import {
  compareRow,
  type ComparisonInput,
  type ComparisonResult,
} from "./comparison";
import { lookupProducts } from "./read-tools";
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const listConversations = (context: AssistantContext) =>
  prisma.assistantConversation.findMany({
    where: context,
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
export const createConversation = (context: AssistantContext) =>
  prisma.assistantConversation.create({ data: context });
export async function getConversation(context: AssistantContext, id: string) {
  const conversation = await prisma.assistantConversation.findFirst({
    where: { ...context, id },
  });
  if (!conversation)
    throw new AssistantHttpError(404, "Conversa não encontrada.");
  return {
    conversation,
    messages: await prisma.assistantMessage.findMany({
      where: { ...context, conversationId: id },
      orderBy: { createdAt: "asc" },
    }),
    comparisons: await prisma.assistantComparison.findMany({
      where: { ...context, conversationId: id },
      orderBy: { createdAt: "desc" },
    }),
  };
}
export async function deleteConversation(
  context: AssistantContext,
  id: string,
) {
  await withLease(context, "chat", async () =>
    withLease(context, "comparison", async () => {
      const result = await prisma.assistantConversation.deleteMany({
        where: { ...context, id },
      });
      if (!result.count)
        throw new AssistantHttpError(404, "Conversa não encontrada.");
    }),
  );
}
export async function withLease<T>(
  context: AssistantContext,
  kind: string,
  action: (token: string) => Promise<T>,
): Promise<T> {
  const id = JSON.stringify([context.projectId, context.userId, kind]),
    token = randomUUID(),
    expiresAt = new Date(Date.now() + (kind === "chat" ? 180000 : 70000));
  const changed = await prisma.assistantLease.updateMany({
    where: { id, expiresAt: { lte: new Date() } },
    data: { token, expiresAt },
  });
  if (!changed.count) {
    try {
      await prisma.assistantLease.create({
        data: { ...context, id, kind, token, expiresAt },
      });
    } catch {
      throw new AssistantHttpError(409, "Já existe uma operação em andamento.");
    }
  }
  try {
    return await action(token);
  } finally {
    await prisma.assistantLease.deleteMany({ where: { id, token } });
  }
}
async function checkpoint<T>(
  context: AssistantContext,
  kind: string,
  token: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    const claim = await tx.assistantLease.updateMany({
      where: { ...context, kind, token, expiresAt: { gt: new Date() } },
      data: { token },
    });
    if (!claim.count)
      throw new AssistantHttpError(
        409,
        "Operação expirada; retome a consulta.",
      );
    return write(tx);
  });
}

export async function sendMessage(
  context: AssistantContext,
  id: string,
  content: unknown,
  key: unknown,
) {
  const requestId = requestKey(key);
  if (typeof content !== "string" || !content.trim() || content.length > 12000)
    throw new AssistantHttpError(400, "Mensagem inválida.");
  await getConversation(context, id);
  return withLease(context, "chat", async (token) => {
    const existing = await prisma.assistantMessage.findUnique({
      where: {
        conversationId_requestId_role: {
          conversationId: id,
          requestId,
          role: "assistant",
        },
      },
    });
    if (existing) {
      const original = await prisma.assistantMessage.findUnique({
        where: {
          conversationId_requestId_role: {
            conversationId: id,
            requestId,
            role: "user",
          },
        },
      });
      if (original?.content !== content)
        throw new AssistantHttpError(
          409,
          "Chave já utilizada para outra mensagem.",
        );
      return existing;
    }
    const spending = await assistantAccounting.begin(context,id,requestId,resolveAssistantModel());
    try {
    const userMessage = await prisma.assistantMessage.upsert({
      where: {
        conversationId_requestId_role: {
          conversationId: id,
          requestId,
          role: "user",
        },
      },
      create: {
        ...context,
        conversationId: id,
        requestId,
        role: "user",
        content,
      },
      update: {},
    });
    if (userMessage.content !== content)
      throw new AssistantHttpError(
        409,
        "Chave já utilizada para outra mensagem.",
      );
    const history = await prisma.assistantMessage.findMany({
      where: { ...context, conversationId: id },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    const result = await runAssistantTurn(
      context,
      history
        .reverse()
        .map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
      {
        modelRequest: async input => {await revalidateContext(context);return spending.request(input);},
        comparisonResult: (runId: string) =>
          getComparisonSummary(context, runId),
      },
    );
    await revalidateContext(context);
    const message = await checkpoint(context, "chat", token, async (tx) => {
      const saved = await tx.assistantMessage.create({
        data: {
          ...context,
          conversationId: id,
          requestId,
          role: "assistant",
          content: result.content,
          evidence: json(result.evidence),
          usage: json(result.usage),
        },
      });
      const firstQuestion = await tx.assistantMessage.findFirst({
        where: { ...context, conversationId: id, role: "user" },
        orderBy: { createdAt: "asc" },
        select: { content: true },
      });
      if (firstQuestion?.content.trim()) {
        await tx.assistantConversation.updateMany({
          where: { ...context, id, title: "Nova conversa" },
          data: { title: firstQuestion.content.trim().slice(0, 80) },
        });
      }
      await tx.assistantConversation.updateMany({
        where: { ...context, id },
        data: { updatedAt: new Date() },
      });
      return saved;
    });
    await spending.finish("completed");
    return message;
    } catch(error) {
      await spending.finish("failed",error instanceof AssistantHttpError ? error.code || "REQUEST_FAILED" : "EXECUTION_FAILED");
      throw error;
    }
  });
}
export async function getComparison(context: AssistantContext, id: string) {
  const value = await prisma.assistantComparison.findFirst({
    where: { ...context, id },
  });
  if (!value) throw new AssistantHttpError(404, "Conferência não encontrada.");
  return value;
}
function validateRows(rows: unknown): ComparisonInput[] {
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000)
    throw new AssistantHttpError(400, "Informe até 2.000 linhas.");
  const inputs = rows.map((raw, index) => {
    if (!raw || typeof raw !== "object")
      throw new AssistantHttpError(400, "Linha inválida.");
    const result: any = {
      sku: "",
      gtin: "",
      name: "",
      row: Number.isInteger(raw.row) && raw.row > 0 ? raw.row : index + 2,
    };
    for (const key of ["sku", "gtin", "name"]) {
      if (raw[key] != null && typeof raw[key] !== "string")
        throw new AssistantHttpError(400, "Identificador inválido.");
      if (typeof raw[key] === "string") {
        if (raw[key].length > 500)
          throw new AssistantHttpError(400, "Identificador muito longo.");
        result[key] = raw[key];
      }
    }
    return result;
  });
  if (!inputs.some((row) => row.sku.trim() || row.gtin.trim()))
    throw new AssistantHttpError(400, "Mapeie SKU ou GTIN.");
  return inputs;
}
export async function createComparison(
  context: AssistantContext,
  id: string,
  rows: unknown,
  key: unknown,
) {
  const requestId = requestKey(key),
    inputs = validateRows(rows);
  await getConversation(context, id);
  return withLease(context, "comparison", async () => {
    const existing = await prisma.assistantComparison.findUnique({
      where: { projectId_userId_requestId: { ...context, requestId } },
    });
    if (existing) {
      if (
        existing.conversationId !== id ||
        JSON.stringify(existing.inputs) !== JSON.stringify(inputs)
      )
        throw new AssistantHttpError(409, "Chave já utilizada.");
      return existing;
    }
    if (
      await prisma.assistantComparison.findFirst({
        where: { ...context, state: "pending" },
      })
    )
      throw new AssistantHttpError(
        409,
        "Retome ou cancele a conferência pendente.",
      );
    return prisma.assistantComparison.create({
      data: { ...context, conversationId: id, requestId, inputs: json(inputs) },
    });
  });
}
export async function deleteComparison(context: AssistantContext, id: string) {
  await withLease(context, "comparison", async () => {
    await getComparison(context, id);
    await prisma.assistantComparison.deleteMany({ where: { ...context, id } });
  });
}
export async function stepComparison(context: AssistantContext, id: string) {
  return withLease(context, "comparison", async (token) => {
    let comparison = await getComparison(context, id);
    if (comparison.state !== "pending") return comparison;
    const inputs = comparison.inputs as unknown as ComparisonInput[],
      results = comparison.results as unknown as ComparisonResult[],
      cache = comparison.cache as Record<string, unknown>;
    const deadline = Date.now() + 40000;
    for (
      let count = 0;
      results.length < inputs.length && count < 5 && Date.now() < deadline;
      count++
    ) {
      await revalidateContext(context);
      const input = inputs[results.length];
      const key = JSON.stringify([input.sku, input.gtin]);
      const duplicateKey = JSON.stringify([
        input.sku.trim(),
        input.gtin.replace(/[\s.\-/]/g, ""),
      ]);
      const duplicate = inputs
        .slice(0, results.length)
        .some(
          (row) =>
            JSON.stringify([
              row.sku?.trim() || "",
              row.gtin?.replace(/[\s.\-/]/g, "") || "",
            ]) === duplicateKey,
        );
      const result =
        cache[key] ??
        (await compareRow(input, (query) =>
          boundedLookup(context, query, deadline),
        ));
      cache[key] = result;
      results.push({ ...(result as ComparisonResult), ...input, duplicate });
      comparison = await checkpoint(context, "comparison", token, (tx) =>
        tx.assistantComparison.update({
          where: { id },
          data: {
            results: json(results),
            cache: json(cache),
            state: results.length === inputs.length ? "complete" : "pending",
          },
        }),
      );
    }
    return comparison;
  });
}

async function boundedLookup(
  context: AssistantContext,
  query: { sku?: string; gtin?: string },
  deadline: number,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookupProducts(
        context,
        { ...query, source: "bling" },
        { signal: controller.signal },
      ),
      new Promise<Awaited<ReturnType<typeof lookupProducts>>>((resolve) => {
        timer = setTimeout(
          () => {
            controller.abort();
            resolve({
              products: [],
              complete: false,
              checkedAt: new Date().toISOString(),
              error: "Limite de tempo atingido.",
            });
          },
          Math.max(1, Math.min(10000, deadline - Date.now())),
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}

async function revalidateContext(context: AssistantContext) {
  const current = await requireAssistantAccess(context.projectId);
  if (
    current.context.userId !== context.userId ||
    current.context.projectId !== context.projectId
  )
    throw new AssistantHttpError(403, "Acesso ao projeto alterado.");
}
export async function getComparisonSummary(
  context: AssistantContext,
  id: string,
) {
  const comparison = await getComparison(context, id),
    results = comparison.results as unknown as ComparisonResult[],
    inputs = comparison.inputs as unknown as ComparisonInput[];
  return {
    id: comparison.id,
    state: comparison.state,
    total: inputs.length,
    processed: results.length,
    results: results.slice(0, 100),
    complete: comparison.state === "complete" && results.length <= 100,
    checkedAt: comparison.updatedAt.toISOString(),
  };
}
