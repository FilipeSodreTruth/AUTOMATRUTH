import { beforeEach, afterEach, it, expect, vi } from "vitest";
const fetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/bling-client", () => ({ blingFetch: fetch }));
import { countBlingProducts } from "@/lib/assistant/catalog-count";
const context = { projectId: "p", userId: "u" };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-29"));
  fetch.mockReset();
});
afterEach(() => vi.useRealTimers());
function catalog(total: number) {
  fetch.mockImplementation(async (_path, options) => {
    const page = options.query.pagina;
    return {
      ok: true,
      body: {
        data: Array.from(
          { length: Math.max(0, Math.min(100, total - (page - 1) * 100)) },
          (_, i) => ({ id: (page - 1) * 100 + i + 1 }),
        ),
      },
    };
  });
}
async function count(
  args?: Parameters<typeof countBlingProducts>[1],
  options?: Parameters<typeof countBlingProducts>[2],
) {
  const promise = countBlingProducts(context, args, options);
  await vi.runAllTimersAsync();
  return promise;
}
it.each([0, 37, 100, 200, 12456, 987654])(
  "counts exact catalog total %i with bounded read-only calls",
  async (total) => {
    catalog(total);
    const result = await count({ criterion: 5, type: "T" });
    expect(result.total).toBe(total);
    expect(result.complete).toBe(true);
    expect(result.source).toBe("bling");
    expect(result.pagesChecked).toBeLessThanOrEqual(30);
    for (const call of fetch.mock.calls) {
      expect(call[0]).toBe("/produtos");
      expect(call[1]).toMatchObject({
        method: "GET",
        retry: false,
        query: { limite: 100, criterio: 5, tipo: "T" },
      });
      expect(call[2]).toBe("p");
    }
    expect(result.scope).toContain("variações");
  },
);
it("supports explicit criteria and type", async () => {
  catalog(4);
  await count({ criterion: 2, type: "PS" });
  expect(fetch.mock.calls[0][1].query).toMatchObject({
    criterio: 2,
    tipo: "PS",
  });
});
it("defaults to the Bling products screen: 44 products, excluding 6 deleted and individual variations", async () => {
  fetch.mockImplementation(async (_path, options) => {
    const { pagina, criterio, tipo } = options.query;
    const total = tipo === "T" ? 265 : criterio === 5 ? 50 : 44;
    return {
      ok: true,
      body: {
        data: Array.from(
          { length: Math.max(0, Math.min(100, total - (pagina - 1) * 100)) },
          (_, i) => ({ id: (pagina - 1) * 100 + i + 1 }),
        ),
      },
    };
  });
  expect(await count()).toMatchObject({ total: 44, complete: true });
});
it.each([null, {}, [null], [{ id: null }], [{ id: 1 }, { id: 1 }]])(
  "never counts malformed data %j",
  async (data) => {
    fetch.mockResolvedValue({ ok: true, body: { data } });
    expect(await count()).toMatchObject({ total: null, complete: false });
  },
);
it("detects ignored page numbers", async () => {
  fetch.mockResolvedValue({
    ok: true,
    body: { data: Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })) },
  });
  expect(await count()).toMatchObject({ total: null, complete: false });
  expect(fetch.mock.calls.length).toBeLessThan(4);
});
it("does not infer total after HTTP or rate-limit failure", async () => {
  fetch.mockResolvedValue({
    ok: false,
    status: 429,
    body: { error: "secret" },
  });
  expect(await count()).toMatchObject({ total: null, complete: false });
  expect(JSON.stringify(await count())).not.toContain("secret");
});
it("observes cancellation without extra requests", async () => {
  const controller = new AbortController();
  fetch.mockImplementation(async () => {
    controller.abort();
    return { ok: true, body: { data: [] } };
  });
  expect(await count(undefined, { signal: controller.signal })).toMatchObject({
    total: null,
    complete: false,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("rejects catalog changes during boundary recheck", async () => {
  catalog(101);
  const original = fetch.getMockImplementation()!;
  let firstCalls = 0;
  fetch.mockImplementation(async (path, options) => {
    if (options.query.pagina === 1 && ++firstCalls > 1)
      return { ok: true, body: { data: [{ id: 999 }] } };
    return original(path, options);
  });
  expect(await count()).toMatchObject({ total: null, complete: false });
});
it("returns incomplete for catalog beyond probe budget", async () => {
  catalog(1e12);
  expect(await count()).toMatchObject({ total: null, complete: false });
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(30);
});
it("spaces actual GET requests by at least 350ms", async () => {
  catalog(12345);
  const original = fetch.getMockImplementation()!,
    times: number[] = [];
  fetch.mockImplementation(async (...args) => {
    times.push(Date.now());
    return original(...args);
  });
  expect((await count()).complete).toBe(true);
  for (let index = 1; index < times.length; index++)
    expect(times[index] - times[index - 1]).toBeGreaterThanOrEqual(350);
});
it("returns incomplete after 40 seconds without starting another GET", async () => {
  catalog(12345);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) => {
    const response = await original(...args);
    vi.setSystemTime(Date.now() + 40001);
    return response;
  });
  expect(await count()).toMatchObject({
    total: null,
    complete: false,
    pagesChecked: 1,
  });
});
it("detects a changed final page on boundary verification", async () => {
  catalog(101);
  const original = fetch.getMockImplementation()!;
  let lastCalls = 0;
  fetch.mockImplementation(async (path, options) => {
    if (options.query.pagina === 2 && ++lastCalls > 1)
      return { ok: true, body: { data: [{ id: 101 }, { id: 102 }] } };
    return original(path, options);
  });
  expect(await count()).toMatchObject({ total: null, complete: false });
});
it("does no work for an already cancelled call", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await count(undefined, { signal: controller.signal })).toMatchObject({
    total: null,
    complete: false,
    pagesChecked: 0,
  });
  expect(fetch).not.toHaveBeenCalled();
});
it("returns incomplete promptly when caller aborts a stalled lower-layer request", async () => {
  const controller = new AbortController();
  fetch.mockImplementation(() => new Promise(() => {}));
  const promise = countBlingProducts(context, undefined, {
    signal: controller.signal,
  });
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  await expect(promise).resolves.toMatchObject({
    total: null,
    complete: false,
    pagesChecked: 1,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
it("caps stalled lower-layer requests despite token renewal ignoring resource timeout", async () => {
  fetch.mockImplementation(() => new Promise(() => {}));
  const promise = countBlingProducts(context);
  await vi.advanceTimersByTimeAsync(40000);
  await expect(promise).resolves.toMatchObject({
    total: null,
    complete: false,
    pagesChecked: 1,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
it("includes pacing time in the hard deadline for later stalled reads", async () => {
  catalog(987654);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) => {
    if (fetch.mock.calls.length === 3) return new Promise(() => {});
    const result = await original(...args);
    if (fetch.mock.calls.length === 2) vi.setSystemTime(Date.now() + 39000);
    return result;
  });
  const started = Date.now();
  const promise = countBlingProducts(context);
  await vi.runAllTimersAsync();
  expect(await promise).toMatchObject({ total: null, complete: false });
  expect(Date.now() - started).toBeLessThanOrEqual(40000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});
it("removes abort listeners and timers after successful reads", async () => {
  catalog(3);
  const controller = new AbortController();
  const add = vi.spyOn(controller.signal, "addEventListener"),
    remove = vi.spyOn(controller.signal, "removeEventListener");
  expect((await count(undefined, { signal: controller.signal })).complete).toBe(
    true,
  );
  expect(add.mock.calls.length).toBeGreaterThan(0);
  expect(remove.mock.calls.length).toBe(add.mock.calls.length);
  expect(vi.getTimerCount()).toBe(0);
});
it.each([0,37,100,207])('counts verified official reader pages without REST: %i',async(total)=>{
 const readPage=vi.fn(async(page:number)=>Array.from({length:Math.max(0,Math.min(100,total-(page-1)*100))},(_,i)=>({id:(page-1)*100+i+1})));
 const result=await count({criterion:5,type:'T'},{readPage});expect(result).toMatchObject({total,complete:true});expect(fetch).not.toHaveBeenCalled();expect(readPage).toHaveBeenCalledWith(1,5,'T');
});
it('rejects official pagination overlap and excessive rows without claiming a count',async()=>{
 for(const length of [100,101]){
  const readPage=vi.fn(async()=>Array.from({length},(_,i)=>({id:i+1})));
  const result=await count(undefined,{readPage});expect(result.total).toBeNull();expect(result.complete).toBe(false);expect(fetch).not.toHaveBeenCalled();
 }
});
