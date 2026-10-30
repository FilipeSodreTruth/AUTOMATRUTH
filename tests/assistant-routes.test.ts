import { beforeEach, describe, it, expect, vi } from "vitest";
vi.mock("@/lib/assistant/access", () => ({
  requireAssistantAccess: vi.fn(async () => ({
    context: { userId: "u", projectId: "p" },
  })),
}));
vi.mock("@/lib/assistant/store", () => ({
  listConversations: vi.fn(async () => []),
  createConversation: vi.fn(async () => ({ id: "c" })),
  getConversation: vi.fn(),
  getComparison: vi.fn(),
  sendMessage: vi.fn(),
}));
import { requireAssistantAccess } from "@/lib/assistant/access";
import * as store from "@/lib/assistant/store";
import { GET as conversationGET } from "@/app/api/assistant/conversations/[id]/route";
import { POST as messagePOST } from "@/app/api/assistant/conversations/[id]/messages/route";
import { GET as comparisonGET } from "@/app/api/assistant/comparisons/[id]/route";
import { GET as exportGET } from "@/app/api/assistant/comparisons/[id]/export/route";
import { GET, POST } from "@/app/api/assistant/conversations/route";
describe("assistant routes", () => {
  it("lists authorized conversations", async () =>
    expect(
      await (
        await GET(
          new Request(
            "http://localhost/api/assistant/conversations?projectId=p",
          ),
        )
      ).json(),
    ).toEqual({ conversations: [] }));
  it("rejects cross-origin writes", async () =>
    expect(
      (
        await POST(
          new Request(
            "http://localhost/api/assistant/conversations?projectId=p",
            {
              method: "POST",
              headers: { origin: "https://evil.test" },
              body: "{}",
            },
          ),
        )
      ).status,
    ).toBe(403));
  it("requires an explicit project", async () =>
    expect(
      (await GET(new Request("http://localhost/api/assistant/conversations")))
        .status,
    ).toBe(400));
});

describe("assistant route isolation and safe failures", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([
    ["history", conversationGET, "GET"],
    ["message", messagePOST, "POST"],
    ["comparison", comparisonGET, "GET"],
    ["export", exportGET, "GET"],
  ] as const)(
    "rejects cross-project %s before storage access",
    async (_label, route, method) => {
      vi.mocked(requireAssistantAccess).mockRejectedValueOnce(
        Object.assign(new Error("Projeto ativo indisponível."), {
          status: 403,
        }),
      );
      const request = new Request(
        "http://localhost/api/assistant/x?projectId=foreign",
        {
          method,
          ...(method === "POST"
            ? { body: JSON.stringify({ content: "hello", requestId: "r" }) }
            : {}),
        },
      );
      const response = await route(request, {
        params: Promise.resolve({ id: "foreign-id" }),
      });
      expect(response.status).toBe(403);
      expect(store.getConversation).not.toHaveBeenCalled();
      expect(store.getComparison).not.toHaveBeenCalled();
      expect(store.sendMessage).not.toHaveBeenCalled();
    },
  );
  it("hides database and provider exception details", async () => {
    vi.mocked(store.listConversations).mockRejectedValueOnce(
      new Error("DATABASE_URL postgres://password=secret"),
    );
    const response = await GET(
      new Request("http://localhost/api/assistant/conversations?projectId=p"),
    );
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/password|DATABASE_URL|secret/);
  });
});

describe("streaming body budgets", () => {
  it("rejects oversized JSON without a content-length before running the agent", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(1000001));
        controller.close();
      },
    });
    const request = new Request(
      "http://localhost/api/assistant/conversations/c/messages?projectId=p",
      { method: "POST", body, duplex: "half" } as RequestInit,
    );
    const response = await messagePOST(request, {
      params: Promise.resolve({ id: "c" }),
    });
    expect(response.status).toBe(413);
    expect(store.sendMessage).not.toHaveBeenCalled();
  });
  it("cancels chunked uploads before multipart parsing once the budget is reached", async () => {
    const { readLimitedBody } = await import("@/lib/assistant/http");
    const cancel = vi.fn();
    const body = new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(10));
      },
      cancel,
    });
    const request = new Request("http://localhost/api/assistant/spreadsheet", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);
    await expect(readLimitedBody(request, 15)).rejects.toMatchObject({
      status: 413,
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

it("rejects oversized multipart streams before spreadsheet parsing", async () => {
  const { POST: spreadsheetPOST } = await import(
    "@/app/api/assistant/spreadsheet/route"
  );
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(5300001));
      controller.close();
    },
  });
  const response = await spreadsheetPOST(
    new Request("http://localhost/api/assistant/spreadsheet?projectId=p", {
      method: "POST",
      body,
      duplex: "half",
      headers: { "content-type": "multipart/form-data; boundary=test" },
    } as RequestInit),
  );
  expect(response.status).toBe(413);
});
