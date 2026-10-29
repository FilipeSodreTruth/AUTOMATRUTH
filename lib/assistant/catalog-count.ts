import { blingFetch } from "@/lib/bling-client";

export type CountArgs = {
  criterion?: 1 | 2 | 3 | 4 | 5;
  type?: "T" | "P" | "S" | "E" | "PS" | "C" | "V";
};
export type CountOptions = {signal?:AbortSignal;readPage?:(page:number,criterion:number,type:string)=>Promise<unknown[]>};
export type BlingCatalogCount = {
  source: "bling";
  total: number | null;
  complete: boolean;
  checkedAt: string;
  scope: string;
  pagesChecked: number;
  error?: string;
};
const MAX_PROBES = 30;
const CRITERIA = {
  1: "últimos incluídos",
  2: "ativos",
  3: "inativos",
  4: "excluídos",
  5: "todos os estados",
};
const TYPES = {
  T: "todos os tipos, incluindo variações",
  P: "produtos simples e produtos pais, sem variações individuais",
  S: "serviços",
  E: "composições",
  PS: "produtos simples",
  C: "produtos com variações (cadastros pais)",
  V: "variações",
};

/** Count by finding the final nonempty page; no product payload leaves this module. */
export async function countBlingProducts(
  context: { projectId: string; userId: string },
  args: CountArgs = {},
  options: CountOptions = {},
): Promise<BlingCatalogCount> {
  const criterion = args.criterion ?? 1,
    type = args.type ?? "P";
  const checkedAt = new Date().toISOString(),
    deadline = Date.now() + 40000;
  let pagesChecked = 0,
    lastCall: number | undefined;
  const scope = `Catálogo da conta Bling do projeto; ${CRITERIA[criterion]}; ${TYPES[type]}.`;
  const base = { source: "bling" as const, checkedAt, scope };
  const pages = new Map<number, string[]>();
  function check() {
    options.signal?.throwIfAborted();
    if (Date.now() >= deadline) throw new Error("deadline");
  }
  async function read(page: number, recheck = false): Promise<string[]> {
    check();
    if (!recheck && pages.has(page)) return pages.get(page)!;
    if (pagesChecked >= MAX_PROBES) throw new Error("budget");
    if (lastCall !== undefined) {
      const delay = 400 - (Date.now() - lastCall);
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    check();
    lastCall = Date.now();
    pagesChecked++;
    const response = options.readPage ? {ok:true,body:{data:await boundedRequest(()=>options.readPage!(page,criterion,type),Math.min(10000,deadline-Date.now()),options.signal)}} : await boundedRequest(
      () =>
        blingFetch<{ data?: unknown }>(
          "/produtos",
          {
            method: "GET",
            retry: false,
            timeoutMs: Math.max(1, Math.min(3000, deadline - Date.now())),
            query: {
              pagina: page,
              limite: 100,
              criterio: criterion,
              tipo: type,
            },
          },
          context.projectId,
        ),
      Math.min(10000, deadline - Date.now()),
      options.signal,
    );
    check();
    if (
      !response.ok ||
      !Array.isArray(response.body?.data) ||
      response.body.data.length > 100
    )
      throw new Error("response");
    const ids = response.body.data.map((item: unknown) => {
      if (!item || typeof item !== "object" || !("id" in item))
        throw new Error("item");
      const id = (item as { id: unknown }).id;
      if (
        (typeof id !== "string" && typeof id !== "number") ||
        !/^\d{1,30}$/.test(String(id))
      )
        throw new Error("id");
      return String(id);
    });
    if (new Set(ids).size !== ids.length) throw new Error("duplicates");
    if (recheck && JSON.stringify(pages.get(page)) !== JSON.stringify(ids))
      throw new Error("changed");
    // A repeated/overlapping page means pagination was ignored or changed mid-count.
    if (ids.length)
      for (const [other, known] of pages) {
        if (other !== page && ids.some((id) => known.includes(id)))
          throw new Error("overlap");
      }
    pages.set(page, ids);
    return ids;
  }
  try {
    if (!Object.hasOwn(CRITERIA, criterion) || !Object.hasOwn(TYPES, type))
      throw new Error("scope");
    const first = await read(1);
    let lastPage = 1,
      lastSize = first.length;
    if (first.length === 100) {
      let low = 1,
        high = 2;
      while ((await read(high)).length === 100) {
        low = high;
        high *= 4;
      }
      // A partial page is already the last page. Empty pages require binary search.
      if (pages.get(high)!.length) {
        lastPage = high;
        lastSize = pages.get(high)!.length;
      } else {
        while (high - low > 1) {
          const middle = Math.floor((low + high) / 2),
            items = await read(middle);
          if (items.length === 100) low = middle;
          else if (items.length === 0) high = middle;
          else {
            low = middle;
            high = middle + 1;
            break;
          }
        }
        lastPage = low;
        lastSize = (await read(lastPage)).length;
      }
    }
    const nextPage = lastPage + 1;
    // Verify boundaries and first page again to detect observed catalog instability.
    if ((await read(nextPage)).length !== 0) throw new Error("boundary");
    await read(1, true);
    if (lastPage !== 1) await read(lastPage, true);
    await read(nextPage, true);
    check();
    return {
      ...base,
      total: (lastPage - 1) * 100 + lastSize,
      complete: true,
      pagesChecked,
    };
  } catch {
    return {
      ...base,
      total: null,
      complete: false,
      pagesChecked,
      error:
        "Não foi possível confirmar a contagem completa do catálogo Bling.",
    };
  }
}

// The shared client may wait for OAuth renewal before its resource timeout starts.
// Bound the caller independently even if that lower-layer promise never settles.
async function boundedRequest<T>(
  request: () => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      onAbort = () => reject(new Error("cancelled"));
      timer = setTimeout(
        () => reject(new Error("timeout")),
        Math.max(1, timeoutMs),
      );
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) {
        onAbort();
        return;
      }
      Promise.resolve().then(request).then(resolve, reject);
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}
