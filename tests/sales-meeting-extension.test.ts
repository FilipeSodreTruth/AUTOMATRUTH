// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, test, vi } from "vitest";
import { readOffers } from "@/lib/sales-meeting";

test("na busca da reunião a extensão lê o valor atual em vez do riscado ou da parcela", async () => {
  const source = readFileSync("tools/ml-pricing-extension/content.js", "utf8");
  const amount = (price: number) =>
    '<span class="andes-money-amount"><span class="andes-money-amount__fraction">' +
    price +
    '</span><span class="andes-money-amount__cents">90</span></span>';
  document.body.innerHTML =
    '<div class="poly-card"><a href="https://produto.mercadolivre.com.br/MLB-123">Cafeteira</a><s>' +
    amount(199) +
    '</s><div class="poly-price__current">' +
    amount(149) +
    '</div><div class="poly-price__installments">' +
    amount(15) +
    "</div></div>";
  const sendMessage = vi.fn(async (_message: { type: string; competitors?: unknown }) => ({ ok: true }));
  vm.runInNewContext(source, {
    document,
    URL,
    URLSearchParams,
    window: {
      location: {
        hostname: "lista.mercadolivre.com.br",
        hash: "#tmPricingResultId=id&tmPricingCallback=https%3A%2F%2Fapp.test%2Fcapture"
      }
    },
    chrome: { storage: { local: { get: async () => ({}) } }, runtime: { sendMessage } }
  });
  await vi.waitFor(() => expect(document.querySelector("#truth-pricing-capture")).toBeTruthy());
  document.querySelector<HTMLButtonElement>("#truth-pricing-capture")!.click();
  const message = sendMessage.mock.calls.find(([body]) => body.type === "truth-pricing-submit")?.[0];
  expect(readOffers(message?.competitors)).toMatchObject([{ title: "Cafeteira", price: "149.90" }]);
});

test("a pré-venda recebe os anúncios renderizados mesmo se a busca substituir o conteúdo e houver outro fluxo", async () => {
  const url = "https://lista.mercadolivre.com.br/baby-look";
  let capture: any;
  document.body.innerHTML = "";
  vm.runInNewContext(readFileSync("tools/ml-pricing-extension/content.js", "utf8"), {
    document,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    window: { location: new URL(url), getComputedStyle: window.getComputedStyle.bind(window) },
    chrome: {
      storage: {
        local: { get: async () => ({ truthMlCompetitorActiveFlow: "antigo" }), remove: async () => {} }
      },
      runtime: {
        onMessage: {
          addListener: (fn: unknown) => {
            capture = fn;
          }
        },
        sendMessage: async () => ({})
      }
    }
  });
  expect(capture).toBeTypeOf("function");
  // happy-dom não calcula geometria.
  const read = () => {
    for (const card of document.querySelectorAll(".poly-card, li")) {
      Object.defineProperty(card, "getClientRects", {
        value: () => [{ width: 300, height: 140 }],
        configurable: true
      });
    }
    let result: any;
    capture({ type: "truth-meeting-read", searchUrl: url }, {}, (response: unknown) => {
      result = response;
    });
    return result;
  };
  expect(read().cards).toEqual([]);
  document.body.innerHTML = `<li class="ui-search-layout__item"><div class="poly-card">
     <img src="data:image/gif;base64,AAAA" data-src="https://http2.mlstatic.com/D_Q_NP_123.webp">
     <a class="poly-component__title" href="https://produto.mercadolivre.com.br/MLB-123#tracking">Baby look</a>
     <s>R$ 42</s><div class="poly-price__current"><span class="andes-money-amount">
       <span class="andes-money-amount__fraction">29</span><span class="andes-money-amount__cents">90</span>
     </span></div><span>R$ 28 com cupom</span>
  </div></li>`;
  expect(read().cards).toEqual([
    {
      title: "Baby look",
      price: 29.9,
      permalink: "https://produto.mercadolivre.com.br/MLB-123",
      thumbnail: "https://http2.mlstatic.com/D_Q_NP_123.webp"
    }
  ]);
});

test("o serviço abre só a pesquisa solicitada pela pré-venda e aguarda os cards sem enviar credenciais ao ML", async () => {
  const searchUrl = "https://lista.mercadolivre.com.br/baby-look";
  const card = { title: "Baby Look", price: 29.9, permalink: "https://produto.mercadolivre.com.br/MLB-123" };
  let listener: any;
  const opened: string[] = [];
  let loads = 0;
  const chrome = {
    runtime: {
      id: "truth",
      onMessage: {
        addListener: (fn: unknown) => {
          listener = fn;
        }
      }
    },
    tabs: {
      create: async ({ url }: { url: string }) => {
        opened.push(url);
        return { id: 42 };
      },
      get: async () => ({ active: true, url: searchUrl }),
      update: async () => ({}),
      sendMessage: async () => ({ cards: ++loads === 1 ? [] : [card] })
    }
  };
  vm.runInNewContext(
    readFileSync("tools/ml-pricing-extension/background.js", "utf8").replace(
      "__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__",
      "https://app.example"
    ),
    { chrome, URL, setTimeout, clearTimeout }
  );
  const start = (origin: string, url = searchUrl) =>
    new Promise<any>((resolve) => {
      const sender = { id: "truth", frameId: 0, tab: { id: 1 }, origin, url: origin + "/pre-venda" };
      if (!listener({ type: "truth-meeting-search", searchUrl: url }, sender, resolve))
        resolve({ ok: false });
    });
  expect((await start("https://outra.example")).ok).toBe(false);
  expect((await start("https://app.example", "https://outro.example/busca")).ok).toBe(false);
  expect(await start("https://app.example")).toMatchObject({ ok: true, cards: [card] });
  expect(opened).toEqual([searchUrl]);
});

test("uma busca lenta não abandona a leitura enquanto a loja ainda carrega", async () => {
  vi.useFakeTimers();
  try {
    let listener: any;
    const searchUrl = "https://lista.mercadolivre.com.br/camiseta";
    const card = { title: "Camiseta", price: 29.9, permalink: "https://produto.mercadolivre.com.br/MLB-123" };
    const started = Date.now();
    const chrome = {
      runtime: {
        id: "truth",
        onMessage: {
          addListener: (fn: unknown) => {
            listener = fn;
          }
        }
      },
      tabs: {
        create: async () => ({ id: 42 }),
        get: async () => ({ active: true, url: searchUrl }),
        update: async () => ({}),
        sendMessage: async () => ({ cards: Date.now() - started > 21000 ? [card] : [] })
      }
    };
    vm.runInNewContext(readFileSync("tools/ml-pricing-extension/background.js", "utf8"), {
      chrome,
      URL,
      setTimeout,
      Date
    });
    const sender = {
      id: "truth",
      frameId: 0,
      tab: { id: 10 },
      origin: "http://localhost:3000",
      url: "http://localhost:3000/pre-venda"
    };
    let reply: unknown;
    listener({ type: "truth-meeting-search", searchUrl }, sender, (data: unknown) => {
      reply = data;
    });
    await vi.advanceTimersByTimeAsync(23000);
    expect(reply).toEqual({ ok: true, cards: [card] });
  } finally {
    vi.useRealTimers();
  }
});

test("lote usa aba temporária, propaga bloqueio e preserva a aba se o usuário navegar", async () => {
  let listener: any;
  const searchUrl = "https://lista.mercadolivre.com.br/Camiseta";
  let url = searchUrl;
  const create = vi.fn(async () => ({id: 42}));
  const remove = vi.fn(async () => {});
  const chrome = {
    runtime: {id:"truth", onMessage:{addListener:(fn:unknown)=>{listener=fn}}},
    tabs: {create, remove, get:async()=>({active:false,url}), sendMessage:async()=>({blocked:true})}
  };
  vm.runInNewContext(readFileSync("tools/ml-pricing-extension/background.js","utf8"),{chrome,URL,setTimeout});
  const origin = "http://localhost:3000";
  const start = () => new Promise<any>(resolve => {
    const sender = {id:"truth", frameId:0, tab:{id:1},origin,url:origin+"/pre-venda"};
    if(!listener({type:"truth-catalog-search",requestId:"test123",searchUrl},sender,resolve))resolve(null);
  });
  expect(await start()).toMatchObject({blocked:true,ok:false});
  expect(create).toHaveBeenCalledWith({url:searchUrl,active:false,openerTabId:1});
  expect(remove).toHaveBeenCalledWith(42);
  url = "https://lista.mercadolivre.com.br/Outro";
  await start();
  expect(remove).toHaveBeenCalledTimes(1);
});

test("lote ativa a busca lenta apenas se a pré-venda continua ativa e retorna ao simulador", async () => {
  vi.useFakeTimers();
  try {
    let listener: any;
    let active = 1;
    const searchUrl = "https://lista.mercadolivre.com.br/Camiseta";
    const update = vi.fn(async (id: number) => {active = id});
    const remove = vi.fn(async () => {});
    const chrome = {
      runtime: {id:"truth", onMessage:{addListener:(fn:unknown)=>{listener=fn}}},
      tabs: {
        create:async()=>({id:42}), update, remove,
        get:async(id:number)=>({active:active===id,url:searchUrl.toLowerCase()}),
        sendMessage: async()=>({cards:active===42?[{price:29.9}]:[]})
      }
    };
    vm.runInNewContext(readFileSync("tools/ml-pricing-extension/background.js","utf8"),{chrome,URL,setTimeout,Date});
    const origin="http://localhost:3000";
    const sender={id:"truth",frameId:0,tab:{id:1},origin,url:origin+"/pre-venda"};
    const reply=vi.fn();
    listener({type:"truth-catalog-search",requestId:"test123",searchUrl},sender,reply);
    await vi.advanceTimersByTimeAsync(7200);
    expect(update.mock.calls.map(c=>c[0])).toEqual([42,1]);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ok:true}));
    expect(remove).toHaveBeenCalledWith(42);
  } finally {
    vi.useRealTimers();
  }
});
