import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const contentSource = readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/content.js"), "utf8");
const backgroundSource = readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/background.js"), "utf8");

class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Array<(event: any) => unknown>>();
  readonly selectors = new Map<string, FakeElement | null>();
  readonly style: Record<string, string> = {};
  parentElement: FakeElement | null = null;
  textContent = "";
  id = "";
  type = "";
  disabled = false;
  href = "";
  currentSrc = "";
  src = "";

  constructor(readonly tagName: string) {}

  append(...nodes: FakeElement[]) {
    nodes.forEach((node) => this.appendChild(node));
  }

  appendChild(node: FakeElement) {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }

  addEventListener(type: string, listener: (event: any) => unknown) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), listener]);
  }

  async trigger(type: string) {
    for (const listener of this.listeners.get(type) || []) {
      await listener({ preventDefault() {}, stopPropagation() {} });
    }
  }

  getAttribute(name: string) {
    return this.attributes.get(name) || null;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  querySelector(selector: string) {
    return this.selectors.get(selector) || null;
  }

  remove() {
    if (!this.parentElement) return;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
}

function descendants(root: FakeElement): FakeElement[] {
  return root.children.flatMap((child) => [child, ...descendants(child)]);
}

function flush() {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
}

function createCard(permalink: string) {
  const card = new FakeElement("li");
  card.textContent = "Concorrente R$ 199,90";
  const link = new FakeElement("a");
  link.href = permalink;
  const title = new FakeElement("h2");
  title.textContent = "Concorrente";
  card.selectors.set('a[href*="MLB-"], a[href*="/p/"], a[href*="mercadolivre.com.br"]', link);
  card.selectors.set(".poly-component__title, .ui-search-item__title, h2, h3", title);
  return { card, link };
}

function createContentHarness(options: {
  hash: string;
  cards?: FakeElement[];
  documentSelectors?: Record<string, FakeElement | null>;
  documentSelectorSequences?: Record<string, Array<FakeElement | null>>;
  hostname?: string;
  pathname?: string;
  storage?: Record<string, unknown>;
  sendMessage?: (message: any) => Promise<any>;
}) {
  const body = new FakeElement("body");
  const documentElement = new FakeElement("html");
  const searchRoot = new FakeElement("main");
  const cards = options.cards || [];
  cards.forEach((card) => body.appendChild(card));
  const getCalls: string[] = [];
  const setCalls: Record<string, unknown>[] = [];
  const storage = { ...(options.storage || {}) };
  const observers: Array<{ callback: () => void; connected: boolean }> = [];

  const document = {
    body,
    documentElement,
    createElement: (tagName: string) => new FakeElement(tagName),
    getElementById: (id: string) => descendants(body).find((element) => element.id === id) || null,
    querySelector: (selector: string) => {
      const sequence = options.documentSelectorSequences?.[selector];
      if (sequence?.length) return sequence.length === 1 ? sequence[0] : sequence.shift() || null;
      if (Object.prototype.hasOwnProperty.call(options.documentSelectors || {}, selector)) {
        return options.documentSelectors?.[selector] || null;
      }
      return selector.includes("ui-search") ? searchRoot : null;
    },
    querySelectorAll: (selector: string) => {
      if (selector.includes("ui-search-layout__item") || selector.includes(".poly-card")) return cards;
      const all = descendants(body);
      if (selector === "[data-truth-ml-competitor-pick]") {
        return all.filter((element) => element.dataset.truthMlCompetitorPick);
      }
      if (selector === "[data-truth-ml-competitor-card]") {
        return all.filter((element) => element.dataset.truthMlCompetitorCard);
      }
      return [];
    }
  };
  const chrome = {
    storage: {
      local: {
        get: async (key: string) => {
          getCalls.push(key);
          return { [key]: storage[key] };
        },
        set: async (value: Record<string, unknown>) => {
          setCalls.push(value);
          Object.assign(storage, value);
        },
        remove: async (key: string) => {
          delete storage[key];
        }
      }
    },
    runtime: { sendMessage: options.sendMessage || (async () => ({ ok: true, body: {} })) }
  };
  const context = {
    URL,
    URLSearchParams,
    MutationObserver: class {
      constructor(callback: () => void) {
        observers.push({ callback, connected: false });
      }
      observe() {
        observers.at(-1)!.connected = true;
      }
      disconnect() {
        observers.at(-1)!.connected = false;
      }
    },
    setTimeout: (callback: () => void) => {
      callback();
      return 1;
    },
    alert() {},
    chrome,
    document,
    history: { replaceState() {} },
    window: {
      addEventListener() {},
      getComputedStyle: () => ({ position: "static" }),
      location: {
        hash: options.hash,
        hostname: options.hostname || "lista.mercadolivre.com.br",
        pathname: options.pathname || "/busca",
        search: "",
        href: `https://${options.hostname || "lista.mercadolivre.com.br"}${options.pathname || "/busca"}${options.hash}`
      }
    }
  };

  return {
    body,
    chrome,
    getCalls,
    run: async () => {
      vm.runInNewContext(contentSource, context);
      await flush();
    },
    setCalls,
    storage,
    window: context.window,
    triggerMutations: () => observers.filter((observer) => observer.connected).forEach((observer) => observer.callback())
  };
}

function competitorTarget(flowId = "flow-1") {
  return {
    flowId,
    callbackUrl: "https://app.example/callback",
    productLabel: "Produto alvo"
  };
}

function competitorHash(target: ReturnType<typeof competitorTarget>) {
  return `#tmMlCompetitorInit=${encodeURIComponent(JSON.stringify(target))}`;
}

describe("modo de selecao de concorrentes ML", () => {
  it("usa somente a chave do fluxo e retorna antes de ler truthBatchState", async () => {
    const target = competitorTarget("flow-isolado");
    const stateKey = "truthMlCompetitor:flow-isolado";
    const harness = createContentHarness({
      hash: competitorHash(target),
      storage: { truthBatchState: { items: [{ id: "lote" }], index: 0 } }
    });

    await harness.run();

    expect(harness.getCalls).toEqual([stateKey]);
    expect(harness.setCalls).toEqual([{
      [stateKey]: { target, selectedCards: [] },
      truthMlCompetitorActiveFlow: "flow-isolado"
    }]);
  });

  it("retoma o picker salvo quando o redirect do ML remove o hash", async () => {
    const target = competitorTarget("flow-retomado");
    const stateKey = "truthMlCompetitor:flow-retomado";
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-concorrente");
    const harness = createContentHarness({
      cards: [card],
      hash: "",
      storage: {
        truthMlCompetitorActiveFlow: "flow-retomado",
        [stateKey]: { target, selectedCards: [] }
      }
    });

    await harness.run();

    expect(harness.getCalls).toEqual(["truthMlCompetitorActiveFlow", stateKey]);
    expect(card.children.some((child) => child.dataset.truthMlCompetitorPick === "1")).toBe(true);
  });

  it("tenta novamente um card quando o permalink MLB hidrata depois", async () => {
    const target = competitorTarget();
    const { card, link } = createCard("https://www.mercadolivre.com.br/produto-sem-id");
    const harness = createContentHarness({ hash: competitorHash(target), cards: [card] });

    await harness.run();

    expect(card.dataset.truthMlCompetitorCard).toBeUndefined();
    link.href = "https://produto.mercadolivre.com.br/MLB-123-concorrente";
    harness.triggerMutations();

    expect(card.dataset.truthMlCompetitorCard).toBe("1");
    expect(card.children.some((child) => child.dataset.truthMlCompetitorPick === "1")).toBe(true);
  });

  it("nao trata o id de /p/ como anuncio e exige metadata de item no card de catalogo", async () => {
    const target = competitorTarget();
    const withoutItem = createCard("https://www.mercadolivre.com.br/p/MLB123456");
    const withItem = createCard("https://www.mercadolivre.com.br/p/MLB654321");
    withItem.card.setAttribute("data-item-id", "MLB789");
    const harness = createContentHarness({
      hash: competitorHash(target),
      cards: [withoutItem.card, withItem.card]
    });

    await harness.run();

    expect(withoutItem.card.children.some((child) => child.dataset.truthMlCompetitorPick === "1")).toBe(false);
    expect(withItem.card.children.some((child) => child.dataset.truthMlCompetitorPick === "1")).toBe(true);
  });

  it("congela o picker durante o envio e conserva a selecao quando o envio falha", async () => {
    const target = competitorTarget();
    const stateKey = "truthMlCompetitor:flow-1";
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-concorrente");
    let resolveSend!: (value: { ok: false; error: string }) => void;
    const sendMessage = () => new Promise<{ ok: false; error: string }>((resolvePromise) => { resolveSend = resolvePromise; });
    const harness = createContentHarness({ hash: competitorHash(target), cards: [card], sendMessage });

    await harness.run();
    const picker = card.children.find((child) => child.dataset.truthMlCompetitorPick === "1")!;
    await picker.trigger("click");
    const save = descendants(harness.body).find((element) => element.textContent === "Salvar 1 concorrentes")!;
    const savePromise = save.trigger("click");
    await flush();
    await picker.trigger("click");

    expect(picker.textContent).toBe("Selecionado");
    expect(harness.storage[stateKey]).toEqual(expect.objectContaining({ selectedCards: [expect.objectContaining({ id: "MLB123" })] }));

    resolveSend({ ok: false, error: "callback indisponivel" });
    await savePromise;

    expect(harness.storage[stateKey]).toEqual(expect.objectContaining({ selectedCards: [expect.objectContaining({ id: "MLB123" })] }));
    expect(save.disabled).toBe(false);
  });
});

describe("background da selecao de concorrentes ML", () => {
  it("posta somente flowId e selections no callback dedicado", async () => {
    let listener: ((message: any, sender: unknown, sendResponse: (response: any) => void) => boolean) | undefined;
    const fetchCalls: Array<{ url: string; init: RequestInit }> = [];
    const responses: unknown[] = [];
    vm.runInNewContext(backgroundSource, {
      chrome: { runtime: { onMessage: { addListener: (registered: typeof listener) => { listener = registered; } } } },
      fetch: async (url: string, init: RequestInit) => {
        fetchCalls.push({ url, init });
        return { ok: true, json: async () => ({ imported: 1 }) };
      }
    });

    const selections = [{ id: "MLB123", permalink: "https://produto.mercadolivre.com.br/MLB-123" }];
    expect(listener!({
      type: "truth-ml-competitors-submit",
      callbackUrl: "https://app.example/callback",
      flowId: "flow-1",
      selections,
      ignored: "nao deve sair"
    }, null, (response) => responses.push(response))).toBe(true);
    await flush();

    expect(fetchCalls).toEqual([{
      url: "https://app.example/callback",
      init: expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ flowId: "flow-1", selections })
      })
    }]);
    expect(responses).toEqual([{ ok: true, body: { imported: 1 } }]);
  });
});

describe("modo de atualizacao de concorrentes ML", () => {
  it("isola o estado por flow, envia o preco do MLB atual e abre o proximo permalink", async () => {
    const price = new FakeElement("span");
    price.textContent = "R$ 199,90";
    const target = {
      ...competitorTarget("refresh-1"),
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      selections: [
        { mlItemId: "MLB1", permalink: "https://produto.mercadolivre.com.br/MLB-1" },
        { mlItemId: "MLB2", permalink: "https://produto.mercadolivre.com.br/MLB-2" }
      ]
    };
    const messages: any[] = [];
    const hash = `#tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`;
    const harness = createContentHarness({
      hash,
      hostname: "produto.mercadolivre.com.br",
      pathname: "/MLB-1",
      documentSelectors: {
        ".ui-pdp-price__second-line .andes-money-amount, .ui-pdp-price__main-container .andes-money-amount, [itemprop='price']": price
      },
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, body: { status: "updated" } };
      }
    });

    await harness.run();
    await flush();

    expect(harness.getCalls).toEqual(["truthMlCompetitorRefresh:refresh-1"]);
    expect(messages).toEqual([{
      type: "truth-ml-competitors-refresh",
      callbackUrl: target.callbackUrl,
      flowId: "refresh-1",
      mlItemId: "MLB1",
      price: 199.9,
      available: true,
      captureStatus: "updated",
      rawData: expect.any(String)
    }]);
    expect(harness.storage["truthMlCompetitorRefresh:refresh-1"]).toEqual(expect.objectContaining({
      index: 1,
      target
    }));
    expect(harness.window.location.href).toContain("https://produto.mercadolivre.com.br/MLB-2#tmMlCompetitorRefreshInit=");
  });

  it("rejeita o preco quando a pagina redireciona para outro MLB", async () => {
    const price = new FakeElement("span");
    price.textContent = "R$ 999,90";
    const target = {
      ...competitorTarget("refresh-mismatch"),
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      selections: [
        { mlItemId: "MLB1", permalink: "https://produto.mercadolivre.com.br/MLB-1" }
      ]
    };
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: `#tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`,
      hostname: "produto.mercadolivre.com.br",
      pathname: "/MLB-999-anuncio-substituto",
      documentSelectors: {
        ".ui-pdp-price__second-line .andes-money-amount, .ui-pdp-price__main-container .andes-money-amount, [itemprop='price']": price
      },
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, body: { status: "identity_mismatch" } };
      }
    });

    await harness.run();
    await flush();

    expect(messages).toEqual([expect.objectContaining({
      mlItemId: "MLB1",
      price: null,
      available: false,
      captureStatus: "identity_mismatch"
    })]);
  });

  it("repete a leitura quando o preco hidrata depois e envia somente o valor confirmado", async () => {
    const price = new FakeElement("span");
    price.textContent = "R$ 245,50";
    const target = {
      ...competitorTarget("refresh-hydrated"),
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      selections: [
        { mlItemId: "MLB8", permalink: "https://produto.mercadolivre.com.br/MLB-8" }
      ]
    };
    const messages: any[] = [];
    const priceSelector =
      ".ui-pdp-price__second-line .andes-money-amount, .ui-pdp-price__main-container .andes-money-amount, [itemprop='price']";
    const harness = createContentHarness({
      hash: `#tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`,
      hostname: "produto.mercadolivre.com.br",
      pathname: "/MLB-8",
      documentSelectorSequences: {
        [priceSelector]: [null, null, price]
      },
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, body: { status: "updated" } };
      }
    });

    await harness.run();
    await flush();

    expect(messages).toEqual([expect.objectContaining({
      mlItemId: "MLB8",
      price: 245.5,
      available: true,
      captureStatus: "updated"
    })]);
  });

  it("envia indisponivel somente quando a pagina confirma o estado", async () => {
    const target = {
      ...competitorTarget("refresh-empty"),
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      selections: [
        { mlItemId: "MLB9", permalink: "https://produto.mercadolivre.com.br/MLB-9" }
      ]
    };
    const messages: any[] = [];
    const unavailable = new FakeElement("div");
    unavailable.textContent = "Este anuncio esta finalizado";
    const harness = createContentHarness({
      hash: `#tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`,
      hostname: "produto.mercadolivre.com.br",
      pathname: "/MLB-9",
      documentSelectors: {
        ".ui-pdp-price__second-line .andes-money-amount, .ui-pdp-price__main-container .andes-money-amount, [itemprop='price']": null,
        ".ui-pdp-message, .ui-pdp-not-found, [data-testid='vip-state-message']": unavailable
      },
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, body: { status: "unavailable" } };
      }
    });

    await harness.run();
    await flush();

    expect(messages[0]).toMatchObject({
      type: "truth-ml-competitors-refresh",
      mlItemId: "MLB9",
      price: null,
      available: false,
      captureStatus: "unavailable"
    });
    expect(descendants(harness.body).some((element) => /indisponivel/i.test(element.textContent))).toBe(true);
    expect(harness.storage["truthMlCompetitorRefresh:refresh-empty"]).toBeUndefined();
  });

  it("reporta falha de captura apos as tentativas sem chamar o anuncio de indisponivel", async () => {
    const target = {
      ...competitorTarget("refresh-failed"),
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      selections: [
        { mlItemId: "MLB7", permalink: "https://produto.mercadolivre.com.br/MLB-7" }
      ]
    };
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: `#tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`,
      hostname: "produto.mercadolivre.com.br",
      pathname: "/MLB-7",
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, body: { status: "capture_failed" } };
      }
    });

    await harness.run();
    await flush();

    expect(messages).toEqual([expect.objectContaining({
      mlItemId: "MLB7",
      price: null,
      available: false,
      captureStatus: "capture_failed"
    })]);
    expect(descendants(harness.body).some((element) => /nao foi possivel ler/i.test(element.textContent))).toBe(true);
  });
});

describe("background da atualizacao de concorrentes ML", () => {
  it("posta somente o payload de refresh no callback dedicado", async () => {
    let listener: ((message: any, sender: unknown, sendResponse: (response: any) => void) => boolean) | undefined;
    const fetchCalls: Array<{ url: string; init: RequestInit }> = [];
    vm.runInNewContext(backgroundSource, {
      chrome: { runtime: { onMessage: { addListener: (registered: typeof listener) => { listener = registered; } } } },
      fetch: async (url: string, init: RequestInit) => {
        fetchCalls.push({ url, init });
        return { ok: true, json: async () => ({ status: "updated" }) };
      }
    });

    expect(listener!({
      type: "truth-ml-competitors-refresh",
      callbackUrl: "https://app.example/browser-refresh?token=scoped",
      flowId: "refresh-1",
      mlItemId: "MLB1",
      price: 199.9,
      available: true,
      captureStatus: "updated",
      rawData: "{\"source\":\"pdp\"}",
      ignored: "nao deve sair"
    }, null, () => {})).toBe(true);
    await flush();

    expect(fetchCalls).toEqual([{
      url: "https://app.example/browser-refresh?token=scoped",
      init: expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          flowId: "refresh-1",
          mlItemId: "MLB1",
          price: 199.9,
          available: true,
          captureStatus: "updated",
          rawData: "{\"source\":\"pdp\"}"
        })
      })
    }]);
  });
});
