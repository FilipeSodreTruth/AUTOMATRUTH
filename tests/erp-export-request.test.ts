import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestErpExport } from "@/lib/erp-export-request";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(["sem resposta", "corpo travado"])("encerra envio %s com resultado incerto, sem reenviar", async scenario => {
  const fetchMock = vi.fn().mockImplementation(() => scenario === "sem resposta"
    ? new Promise(() => {})
    : Promise.resolve({ ok: true, status: 200, json: () => new Promise(() => {}) }));
  vi.stubGlobal("fetch", fetchMock);
  const pending = requestErpExport("/api/export/bling-api", { method: "POST" }, 1000);
  const failure = expect(pending).rejects.toThrow(/tempo.*confirma|confirm.*tempo/i);
  await vi.advanceTimersByTimeAsync(1000);
  await failure;
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("retorna a confirmacao do servidor e cancela o temporizador", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, action: "updated" }))));
  const result = await requestErpExport("/api/export/bling-api", { method: "POST" }, 1000);
  expect(result.response.ok).toBe(true);
  expect(result.data).toEqual({ ok: true, action: "updated" });
  expect(vi.getTimerCount()).toBe(0);
});
