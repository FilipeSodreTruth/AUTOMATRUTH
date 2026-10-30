import { beforeEach, describe, it, expect, vi } from "vitest";
const db = vi.hoisted(() => ({
  assistantLease: { updateMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  assistantConversation: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  assistantMessage: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    create: vi.fn(),
  },
  assistantComparison: {
    findFirst: vi.fn(),
    update: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/assistant/agent", () => ({ runAssistantTurn: vi.fn(), resolveAssistantModel:()=>"openai/gpt-6-luna" }));
const spending=vi.hoisted(()=>({begin:vi.fn(),request:vi.fn(),finish:vi.fn()}));
vi.mock("@/lib/assistant/spend",()=>({assistantAccounting:{begin:spending.begin}}));
vi.mock("@/lib/assistant/read-tools", () => ({ lookupProducts: vi.fn() }));
vi.mock("@/lib/assistant/access", () => ({ requireAssistantAccess: vi.fn() }));
import { requireAssistantAccess } from "@/lib/assistant/access";
import { runAssistantTurn } from "@/lib/assistant/agent";
import { lookupProducts } from "@/lib/assistant/read-tools";
import {
  withLease,
  getComparison,
  getConversation,
  stepComparison,
  createComparison,
  getComparisonSummary,
  sendMessage,
} from "@/lib/assistant/store";
const context = { projectId: "p", userId: "u" };
beforeEach(() => {
  vi.resetAllMocks();
  spending.begin.mockResolvedValue({request:spending.request,finish:spending.finish});
  vi.mocked(requireAssistantAccess).mockResolvedValue({ context } as any);
});
describe("assistant persistence isolation and concurrency", () => {
  it("scopes history to author and project", async () => {
    db.assistantConversation.findFirst.mockResolvedValue(null);
    await expect(getConversation(context, "foreign")).rejects.toMatchObject({
      status: 404,
    });
    expect(db.assistantConversation.findFirst).toHaveBeenCalledWith({
      where: { ...context, id: "foreign" },
    });
  });
  it("scopes reports to author and project", async () => {
    db.assistantComparison.findFirst.mockResolvedValue(null);
    await expect(getComparison(context, "foreign")).rejects.toMatchObject({
      status: 404,
    });
    expect(db.assistantComparison.findFirst).toHaveBeenCalledWith({
      where: { ...context, id: "foreign" },
    });
  });
  it("does not run a second concurrent operation", async () => {
    db.assistantLease.updateMany.mockResolvedValue({ count: 0 });
    db.assistantLease.create.mockRejectedValue(new Error("unique"));
    const action = vi.fn();
    await expect(withLease(context, "chat", action)).rejects.toMatchObject({
      status: 409,
    });
    expect(action).not.toHaveBeenCalled();
  });
  it("releases only its own fencing token after failure", async () => {
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    await expect(
      withLease(context, "chat", async () => {
        throw new Error("provider");
      }),
    ).rejects.toThrow("provider");
    expect(db.assistantLease.deleteMany).toHaveBeenCalledWith({
      where: {
        id: JSON.stringify(["p", "u", "chat"]),
        token: expect.any(String),
      },
    });
  });
});

describe("comparison checkpoints", () => {
  it("processes at most five rows, caching duplicate lookups and preserving each original line", async () => {
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    db.$transaction.mockImplementation(async (action) => action(db));
    const inputs = Array.from({ length: 7 }, (_, i) => ({
      row: i + 2,
      sku: "001",
      gtin: "",
      name: "linha " + i,
    }));
    const comparison = {
      id: "c",
      state: "pending",
      inputs,
      results: [],
      cache: {},
    };
    db.assistantComparison.findFirst.mockResolvedValue(comparison);
    db.assistantComparison.update.mockImplementation(async ({ data }) => ({
      ...comparison,
      ...data,
    }));
    vi.mocked(lookupProducts).mockResolvedValue({
      products: [],
      complete: true,
      checkedAt: "2026-10-29",
    });
    const result = await stepComparison(context, "c");
    expect(result.results).toHaveLength(5);
    expect(result.state).toBe("pending");
    expect(lookupProducts).toHaveBeenCalledTimes(1);
    expect(
      (result.results as unknown as Array<Record<string, unknown>>)[4],
    ).toMatchObject({ row: 6, name: "linha 4", sku: "001", duplicate: true });
    expect(db.assistantComparison.update).toHaveBeenCalledTimes(5);
  });
});

describe("comparison authorization and input boundaries", () => {
  it("retains blank and name-only rows for deterministic invalid classification", async () => {
    db.assistantConversation.findFirst.mockResolvedValue({ id: "c" });
    Object.assign(db.assistantConversation, { findMany: vi.fn() });
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    db.assistantComparison.findUnique.mockResolvedValue(null);
    db.assistantComparison.create.mockImplementation(async ({ data }) => data);
    // getConversation fetches associated messages after finding the conversation.
    db.assistantMessage.findMany.mockResolvedValue([]);
    (db.assistantComparison as any).findMany = vi.fn(async () => []);
    const rows = [
      { row: 2, sku: "001" },
      { row: 3, name: "only name" },
      { row: 4 },
    ];
    const result = await createComparison(context, "c", rows, "request");
    expect(result.inputs).toHaveLength(3);
  });
  it("rejects excessively long names before persistence", async () => {
    await expect(
      createComparison(
        context,
        "c",
        [{ sku: "001", name: "x".repeat(501) }],
        "request",
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(db.assistantComparison.create).not.toHaveBeenCalled();
  });
  it("bounds comparison evidence and excludes stored cache and inputs", async () => {
    db.assistantComparison.findFirst.mockResolvedValue({
      id: "c",
      state: "complete",
      inputs: Array(120).fill({ sku: "001" }),
      results: Array(120).fill({ status: "ausente" }),
      cache: { secret: "internal" },
      updatedAt: new Date("2026-10-29"),
    });
    const summary = await getComparisonSummary(context, "c");
    expect(summary.results).toHaveLength(100);
    expect(summary).toMatchObject({
      total: 120,
      processed: 120,
      complete: false,
    });
    expect(summary).not.toHaveProperty("inputs");
    expect(summary).not.toHaveProperty("cache");
  });
  it("does not save a checkpoint after its lease was replaced", async () => {
    db.assistantLease.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    db.$transaction.mockImplementation(async (action) => action(db));
    db.assistantComparison.findFirst.mockResolvedValue({
      id: "c",
      state: "pending",
      inputs: [{ row: 2, sku: "001", gtin: "", name: "" }],
      results: [],
      cache: {},
    });
    vi.mocked(lookupProducts).mockResolvedValue({
      products: [],
      complete: true,
      checkedAt: "now",
    });
    await expect(stepComparison(context, "c")).rejects.toMatchObject({
      status: 409,
    });
    expect(db.assistantComparison.update).not.toHaveBeenCalled();
  });
  it("stops if access is revalidated under a different author", async () => {
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    db.assistantComparison.findFirst.mockResolvedValue({
      id: "c",
      state: "pending",
      inputs: [{ row: 2, sku: "001", gtin: "", name: "" }],
      results: [],
      cache: {},
    });
    vi.mocked(requireAssistantAccess).mockResolvedValue({
      context: { projectId: "p", userId: "different" },
    } as any);
    await expect(stepComparison(context, "c")).rejects.toMatchObject({
      status: 403,
    });
    expect(lookupProducts).not.toHaveBeenCalled();
  });
});

describe("chat checkpoint authorization", () => {
  it("does not persist a model reply when the session author changes", async () => {
    db.assistantConversation.findFirst.mockResolvedValue({ id: "c" });
    db.assistantMessage.findMany.mockResolvedValue([]);
    (db.assistantComparison as any).findMany = vi.fn(async () => []);
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    db.assistantMessage.findUnique.mockResolvedValue(null);
    db.assistantMessage.upsert.mockResolvedValue({ content: "hello" });
    vi.mocked(runAssistantTurn).mockResolvedValue({
      content: "reply",
      evidence: [],
      usage: {},
    });
    vi.mocked(requireAssistantAccess).mockResolvedValue({
      context: { projectId: "p", userId: "other" },
    } as any);
    await expect(
      sendMessage(context, "c", "hello", "request"),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.assistantMessage.create).not.toHaveBeenCalled();
  });
});

describe("cache validation isolation", () => {
  it("never reuses a valid lookup for a raw invalid identifier with matching trimmed code", async () => {
    db.assistantLease.updateMany.mockResolvedValue({ count: 1 });
    db.$transaction.mockImplementation(async (action) => action(db));
    const inputs = [
        { row: 2, sku: "001", gtin: "", name: "" },
        { row: 3, sku: "\n001", gtin: "", name: "" },
      ],
      comparison = {
        id: "c",
        state: "pending",
        inputs,
        results: [],
        cache: {},
      };
    db.assistantComparison.findFirst.mockResolvedValue(comparison);
    db.assistantComparison.update.mockImplementation(async ({ data }) => ({
      ...comparison,
      ...data,
    }));
    vi.mocked(lookupProducts).mockResolvedValue({
      products: [
        {
          id: "product",
          source: "bling",
          sku: "001",
          gtin: null,
          name: "product",
        },
      ],
      complete: true,
      checkedAt: "now",
    });
    const result = await stepComparison(context, "c");
    expect((result.results as any)[0].status).toBe("encontrado");
    expect((result.results as any)[1].status).toBe("identificador_invalido");
  });
});


describe("conversation titles", () => {
  function prepare(firstQuestion: string) {
    db.assistantConversation.findFirst.mockResolvedValue({id:"c",title:"Nova conversa"});
    db.assistantMessage.findMany.mockResolvedValue([]);
    (db.assistantComparison as any).findMany = vi.fn(async()=>[]);
    db.assistantLease.updateMany.mockResolvedValue({count:1});
    db.assistantMessage.findUnique.mockResolvedValue(null);
    db.assistantMessage.upsert.mockImplementation(async({create})=>create);
    db.assistantMessage.findFirst.mockResolvedValue({content:firstQuestion});
    db.assistantMessage.create.mockImplementation(async({data})=>data);
    let inCheckpoint = false;
    db.assistantConversation.updateMany.mockImplementation(async () => {
      expect(inCheckpoint).toBe(true);
      return {count:1};
    });
    db.$transaction.mockImplementation(async(action)=>{
      inCheckpoint=true;
      try { return await action(db); } finally { inCheckpoint=false; }
    });
    vi.mocked(runAssistantTurn).mockResolvedValue({content:"reply",evidence:[],usage:{}});
  }
  it("titles a new conversation from its earliest user question inside the reply checkpoint",async()=>{
    prepare("  "+"Minha pergunta ".repeat(10)+"  ");
    await sendMessage(context,"c","latest question","request");
    expect(db.assistantMessage.findFirst).toHaveBeenCalledWith({where:{...context,conversationId:"c",role:"user"},orderBy:{createdAt:"asc"},select:{content:true}});
    expect(db.assistantConversation.updateMany).toHaveBeenCalledWith({where:{...context,id:"c",title:"Nova conversa"},data:{title:"Minha pergunta ".repeat(10).trim().slice(0,80)}});
    expect(db.assistantConversation.update).not.toHaveBeenCalled();
    expect(db.assistantConversation.updateMany.mock.invocationCallOrder[0]).toBeGreaterThan(db.assistantMessage.create.mock.invocationCallOrder[0]);
  });
  it("never changes a title after an expired reply checkpoint",async()=>{
    prepare("first question");
    db.assistantLease.updateMany.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0});
    await expect(sendMessage(context,"c","latest question","request")).rejects.toMatchObject({status:409});
    expect(db.assistantConversation.updateMany).not.toHaveBeenCalled();
  });
});

it("keeps chat fenced for 180 seconds while comparison retains 70 seconds",async()=>{
 db.assistantLease.updateMany.mockResolvedValue({count:1});
 const now=Date.now();
 await withLease(context,"chat",async()=>{});
 expect(db.assistantLease.updateMany.mock.calls[0][0].data.expiresAt.getTime()-now).toBeGreaterThanOrEqual(180000);
 await withLease(context,"comparison",async()=>{});
 expect(db.assistantLease.updateMany.mock.calls[1][0].data.expiresAt.getTime()-Date.now()).toBeLessThanOrEqual(70000);
});

it('does not run the model or persist a new question after quota admission is denied',async()=>{
 db.assistantConversation.findFirst.mockResolvedValue({id:'c'});db.assistantMessage.findMany.mockResolvedValue([]);(db.assistantComparison as any).findMany=vi.fn(async()=>[]);db.assistantLease.updateMany.mockResolvedValue({count:1});db.assistantMessage.findUnique.mockResolvedValue(null);
 spending.begin.mockRejectedValue(Object.assign(new Error('quota'),{status:429}));
 await expect(sendMessage(context,'c','pergunta','r')).rejects.toMatchObject({status:429});
 expect(runAssistantTurn).not.toHaveBeenCalled();expect(db.assistantMessage.upsert).not.toHaveBeenCalled();
});
it('replays a stored answer without spending or consuming a new daily turn',async()=>{
 db.assistantConversation.findFirst.mockResolvedValue({id:'c'});db.assistantMessage.findMany.mockResolvedValue([]);(db.assistantComparison as any).findMany=vi.fn(async()=>[]);db.assistantLease.updateMany.mockResolvedValue({count:1});
 db.assistantMessage.findUnique.mockResolvedValueOnce({id:'saved',content:'resposta'}).mockResolvedValueOnce({content:'pergunta'});
 const result=await sendMessage(context,'c','pergunta','r');expect(result.id).toBe('saved');expect(spending.begin).not.toHaveBeenCalled();expect(runAssistantTurn).not.toHaveBeenCalled();
});
