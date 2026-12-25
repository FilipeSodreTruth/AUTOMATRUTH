import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const contentSource = readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/content.js"), "utf8");
const backgroundSource = readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/background.js"), "utf8");
const configuredBackgroundSource = backgroundSource.replace(
  "__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__",
  "https://app.example"
);
const manifest = JSON.parse(readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/manifest.json"), "utf8"));

class FakeText {
  readonly nodeType = 3;
  parentElement: FakeElement | null = null;

  constructor(public nodeValue: string) {}
}

class FakeElement {
  readonly nodeType = 1;
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly childNodes: Array<FakeElement | FakeText> = [];
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Array<(event: any) => unknown>>();
  readonly selectors = new Map<string, FakeElement | null>();
  readonly selectorLists = new Map<string, FakeElement[]>();
  readonly style: Record<string, string> = {};
  parentElement: FakeElement | null = null;
  id = "";
  type = "";
  disabled = false;
  hidden = false;
  href = "";
  currentSrc = "";
  src = "";

  constructor(readonly tagName: string) {}

  get textContent() {
    return this.childNodes.map((node) => node.nodeType === 3 ? node.nodeValue : node.textContent).join("");
  }

  set textContent(value: string) {
    this.children.splice(0);
    this.childNodes.splice(0);
    if (value) this.appendChild(new FakeText(value));
  }

  append(...nodes: FakeElement[]) {
    nodes.forEach((node) => this.appendChild(node));
  }

  appendChild<T extends FakeElement | FakeText>(node: T) {
    node.parentElement = this;
    this.childNodes.push(node);
    if (node instanceof FakeElement) this.children.push(node);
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
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === "hidden") this.hidden = true;
  }

  hasAttribute(name: string) {
    return this.attributes.has(name);
  }

  querySelector(selector: string) {
    const listed = this.selectorLists.get(selector);
    const selected = listed ? listed[0] || null : this.selectors.get(selector) || null;
    if (selected && !selected.parentElement) selected.parentElement = this;
    return selected;
  }

  querySelectorAll(selector: string) {
    const listed = this.selectorLists.get(selector);
    if (listed) {
      listed.forEach((selected) => { if (!selected.parentElement) selected.parentElement = this; });
      return listed;
    }
    const selected = this.selectors.get(selector);
    if (selected && !selected.parentElement) selected.parentElement = this;
    return selected ? [selected] : [];
  }

  getBoundingClientRect() {
    return { width: this.hidden ? 0 : 200, height: this.hidden ? 0 : 100, top: 0, left: 0 };
  }

  remove() {
    if (!this.parentElement) return;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement.childNodes.splice(this.parentElement.childNodes.indexOf(this), 1);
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
  cardSequences?: FakeElement[][];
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
  const removeCalls: string[] = [];
  const replaceStateCalls: unknown[][] = [];
  const storage = { ...(options.storage || {}) };
  const observers: Array<{ callback: () => void; connected: boolean }> = [];
  let cardSequenceIndex = 0;
  let timerCalls = 0;
  const alerts: string[] = [];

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
      if (selector.includes("ui-search-layout__item") || selector.includes(".poly-card")) {
        const sequence = options.cardSequences;
        if (!sequence?.length) return cards;
        const selected = sequence[Math.min(cardSequenceIndex, sequence.length - 1)];
        cardSequenceIndex += 1;
        return selected;
      }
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
          removeCalls.push(key);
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
      timerCalls += 1;
      callback();
      return 1;
    },
    alert(message: string) { alerts.push(message); },
    chrome,
    document,
    history: { replaceState: (...args: unknown[]) => { replaceStateCalls.push(args); } },
    window: {
      addEventListener() {},
      getComputedStyle: (element: FakeElement) => ({
        position: element.style.position || "static",
        display: element.style.display || "block",
        visibility: element.style.visibility || "visible",
        opacity: element.style.opacity || "1"
      }),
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
    alerts,
    chrome,
    getCalls,
    removeCalls,
    replaceStateCalls,
    run: async () => {
      vm.runInNewContext(contentSource, context);
      await flush();
    },
    setCalls,
    storage,
    get timerCalls() { return timerCalls; },
    window: context.window,
    triggerMutations: () => observers.filter((observer) => observer.connected).forEach((observer) => observer.callback())
  };
}

function opportunityTarget(flowId = "op-flow") {
  return {
    token: "opportunity-secret",
    flowId,
    itemId: "item-1",
    batchId: "batch-1",
    projectId: "p1",
    userId: "u1",
    photoEvidenceHash: "a".repeat(64),
    profileConfirmationHash: "b".repeat(64),
    prerequisiteHash: "c".repeat(64),
    callbackUrl: "https://app.example/api/opportunities/items/item-1/browser-capture",
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    queries: [
      { index: 0, text: "legging feminina" },
      { index: 1, text: "legging suplex" },
      { index: 2, text: "legging academia" }
    ]
  };
}

function opportunityHash(target: ReturnType<typeof opportunityTarget>) {
  return `#tmOpportunityInit=${encodeURIComponent(JSON.stringify(target))}`;
}

describe("modo de pesquisa publica de oportunidades", () => {
  it("remove o fragmento imediatamente, coleta somente cards visiveis e avanca apos sucesso", async () => {
    const target = opportunityTarget();
    const visible = createCard("https://produto.mercadolivre.com.br/MLB-123-legging").card;
    const price = new FakeElement("span");
    price.textContent = "R$ 129,90";
    visible.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    const sponsored = new FakeElement("span");
    sponsored.textContent = "Patrocinado";
    const shipping = new FakeElement("span");
    shipping.textContent = "Frete gratis FULL";
    visible.selectors.set(".poly-component__ads-promotions, .ui-search-item__highlight-label, [class*='sponsor']", sponsored);
    visible.selectors.set(".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']", shipping);
    visible.textContent = "CONTEUDO EXTERNO DO CARD NAO CONFIAVEL";
    const hidden = createCard("https://produto.mercadolivre.com.br/MLB-999-hidden").card;
    hidden.hidden = true;
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [visible, hidden],
      sendMessage: async (message) => {
        messages.push(message);
        if (message.type === "truth-opportunity-register") return { ok: true, body: { index: 0 } };
        return { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(harness.replaceStateCalls).toHaveLength(1);
    expect(messages).toEqual([{
      type: "truth-opportunity-register",
      target
    }, {
      type: "truth-opportunity-submit",
      callbackUrl: target.callbackUrl,
      token: "opportunity-secret",
      flowId: "op-flow",
      itemId: "item-1",
      batchId: "batch-1",
      projectId: "p1",
      userId: "u1",
      photoEvidenceHash: "a".repeat(64),
      profileConfirmationHash: "b".repeat(64),
      prerequisiteHash: "c".repeat(64),
      queryIndex: 0,
      queryText: "legging feminina",
      sourceUrl: "https://lista.mercadolivre.com.br/legging-feminina",
      capturedAt: expect.any(String),
      cards: [expect.objectContaining({
        id: "MLB123",
        permalink: "https://produto.mercadolivre.com.br/MLB-123-legging",
        title: "Concorrente",
        price: 129.9,
        position: 1,
        sponsored: true,
        catalogListing: null,
        fullShipping: null,
        freeShipping: null,
        sellerId: null,
        rawText: "Concorrente R$ 129,90 Patrocinado Frete gratis FULL"
      })]
    }]);
    expect(JSON.stringify(messages[1])).not.toMatch(/sales|sold_quantity|demand/i);
    expect(harness.setCalls).toEqual([]);
    expect(harness.window.location.href).toContain("https://lista.mercadolivre.com.br/legging-suplex#tmOpportunityInit=");
  });

  it("limpa o fluxo expirado sem enviar", async () => {
    const target = { ...opportunityTarget("expired"), expiresAt: Math.floor(Date.now() / 1000) - 1 };
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      sendMessage: async (message) => { messages.push(message); return { ok: true }; }
    });

    await harness.run();

    expect(messages).toEqual([]);
    expect(harness.setCalls).toEqual([]);
    expect(harness.removeCalls).toEqual([]);
  });

  it("nao envia captura vazia quando um card de catalogo nao revela id de anuncio", async () => {
    const target = opportunityTarget("no-hidden-json");
    const { card } = createCard("https://www.mercadolivre.com.br/p/MLB123456");
    card.setAttribute("data-raw-data", JSON.stringify({ item_id: "MLB999" }));
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        if (message.type === "truth-opportunity-register") return { ok: true, body: { index: 0 } };
        return { ok: true, body: { captured: 0, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages).toHaveLength(1);
    expect(harness.alerts).toEqual(["Nenhum anuncio visivel foi encontrado. Aguarde a pagina carregar e tente novamente nesta mesma busca."]);
    expect(harness.timerCalls).toBeGreaterThan(0);
    expect(harness.timerCalls).toBeLessThanOrEqual(8);
  });

  it("aguarda hidratacao por tempo delimitado antes de capturar cards visiveis", async () => {
    const target = opportunityTarget("wait-visible");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    const price = new FakeElement("span");
    price.textContent = "R$ 129,90";
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      // collectResultCards consulta dois seletores cobertos pelo harness por tentativa.
      cardSequences: [[], [], [], [], [card]],
      sendMessage: async (message) => {
        messages.push(message);
        return message.type === "truth-opportunity-register"
          ? { ok: true, body: { index: 0 } }
          : { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages.map((message) => message.type)).toEqual([
      "truth-opportunity-register",
      "truth-opportunity-submit"
    ]);
    expect(messages[1].cards).toHaveLength(1);
    expect(harness.timerCalls).toBe(2);
  });

  it("ignora texto, atributos e descendentes ocultos ao montar o card", async () => {
    const target = opportunityTarget("visible-only");
    const { card, link } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    card.textContent = "Patrocinado Frete gratis FULL R$ 1,00 vendedor 999";
    card.setAttribute("data-seller-id", "999");
    link.setAttribute("data-seller-id", "888");
    const hiddenTitle = new FakeElement("h2");
    hiddenTitle.textContent = "Titulo oculto";
    hiddenTitle.hidden = true;
    const visibleTitle = new FakeElement("h2");
    visibleTitle.textContent = "Titulo visivel";
    const hiddenPrice = new FakeElement("span");
    hiddenPrice.textContent = "R$ 1,00";
    hiddenPrice.hidden = true;
    const visiblePrice = new FakeElement("span");
    visiblePrice.textContent = "R$ 149,90";
    const hiddenShipping = new FakeElement("span");
    hiddenShipping.textContent = "Frete gratis FULL";
    hiddenShipping.hidden = true;
    card.selectorLists.set(".poly-component__title, .ui-search-item__title, h2, h3", [hiddenTitle, visibleTitle]);
    card.selectorLists.set(".andes-money-amount, .price-tag, [class*='price']", [hiddenPrice, visiblePrice]);
    card.selectorLists.set(".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']", [hiddenShipping]);
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        return message.type === "truth-opportunity-register"
          ? { ok: true, body: { index: 0 } }
          : { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages[1].cards[0]).toMatchObject({
      title: "Titulo visivel",
      price: 149.9,
      sponsored: null,
      fullShipping: null,
      freeShipping: null,
      sellerId: null,
      rawText: "Titulo visivel R$ 149,90"
    });
  });

  it("descendentes ocultos e scripts nao contaminam texto, preco ou flags", async () => {
    const target = opportunityTarget("nested-hidden");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    const title = new FakeElement("h2");
    const visibleTitleA = new FakeElement("span");
    visibleTitleA.textContent = "Titulo ";
    const visibleTitleB = new FakeElement("span");
    visibleTitleB.textContent = "visivel";
    const displayNone = new FakeElement("span");
    displayNone.style.display = "none";
    displayNone.textContent = " Patrocinado R$ 1,00";
    const hidden = new FakeElement("span");
    hidden.setAttribute("hidden", "");
    hidden.textContent = " FULL";
    const ariaHidden = new FakeElement("span");
    ariaHidden.setAttribute("aria-hidden", "true");
    ariaHidden.textContent = " Frete gratis";
    const transparent = new FakeElement("span");
    transparent.style.opacity = "0";
    transparent.textContent = " Catalogo";
    const invisible = new FakeElement("span");
    invisible.style.visibility = "hidden";
    invisible.textContent = " Titulo oculto";
    const collapsed = new FakeElement("span");
    collapsed.style.visibility = "collapse";
    collapsed.textContent = " R$ 999,99";
    const script = new FakeElement("script");
    script.textContent = JSON.stringify({ title: "JSON oculto", price: 0, sponsored: true });
    const style = new FakeElement("style");
    style.textContent = ".card::after { content: 'Catalogo'; }";
    const noscript = new FakeElement("noscript");
    noscript.textContent = "Frete gratis";
    const template = new FakeElement("template");
    template.textContent = "R$ 0,01 FULL";
    title.append(
      visibleTitleA, displayNone, hidden, ariaHidden, transparent, invisible, collapsed,
      script, style, noscript, template, visibleTitleB
    );

    const price = new FakeElement("span");
    const currency = new FakeElement("span");
    currency.textContent = "R$ ";
    const fraction = new FakeElement("span");
    fraction.textContent = "149";
    const hiddenCents = new FakeElement("span");
    hiddenCents.style.display = "none";
    hiddenCents.textContent = "01";
    price.append(currency, fraction, hiddenCents);
    price.selectors.set(".andes-money-amount__fraction, .price-tag-fraction", fraction);
    price.selectors.set(".andes-money-amount__cents, .price-tag-cents", hiddenCents);

    const sponsored = new FakeElement("span");
    const hiddenSponsored = new FakeElement("span");
    hiddenSponsored.setAttribute("aria-hidden", "true");
    hiddenSponsored.textContent = "Patrocinado";
    sponsored.append(hiddenSponsored);
    const shipping = new FakeElement("span");
    const hiddenShipping = new FakeElement("span");
    hiddenShipping.style.opacity = "0";
    hiddenShipping.textContent = "Frete gratis FULL";
    shipping.append(hiddenShipping);
    const catalog = new FakeElement("span");
    const hiddenCatalog = new FakeElement("span");
    hiddenCatalog.hidden = true;
    hiddenCatalog.textContent = "Catalogo";
    catalog.append(hiddenCatalog);

    card.selectors.set(".poly-component__title, .ui-search-item__title, h2, h3", title);
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    card.selectors.set(".poly-component__ads-promotions, .ui-search-item__highlight-label, [class*='sponsor']", sponsored);
    card.selectors.set(".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']", shipping);
    card.selectors.set(".poly-component__catalog, .ui-search-item__catalog, [class*='catalog']", catalog);
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        return message.type === "truth-opportunity-register"
          ? { ok: true, body: { index: 0 } }
          : { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages[1].cards[0]).toMatchObject({
      title: "Titulo visivel",
      price: 149,
      sponsored: null,
      catalogListing: null,
      fullShipping: null,
      freeShipping: null,
      rawText: "Titulo visivel R$ 149"
    });
  });

  it("preserva spans visiveis, centavos e labels publicos normalizados", async () => {
    const target = opportunityTarget("nested-visible");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    const title = new FakeElement("h2");
    const titleA = new FakeElement("span");
    titleA.textContent = "  Legging ";
    const titleB = new FakeElement("span");
    titleB.textContent = " Premium  ";
    title.append(titleA, titleB);
    const price = new FakeElement("span");
    const currency = new FakeElement("span");
    currency.textContent = "R$ ";
    const fraction = new FakeElement("span");
    fraction.textContent = "199";
    const separator = new FakeText(",");
    const cents = new FakeElement("span");
    cents.textContent = "90";
    price.append(currency, fraction);
    price.appendChild(separator);
    price.append(cents);
    price.selectors.set(".andes-money-amount__fraction, .price-tag-fraction", fraction);
    price.selectors.set(".andes-money-amount__cents, .price-tag-cents", cents);
    const sponsored = new FakeElement("span");
    sponsored.textContent = " Patrocinado ";
    const shipping = new FakeElement("span");
    shipping.textContent = " Frete gratis FULL ";
    const catalog = new FakeElement("span");
    catalog.textContent = " Catalogo ";
    card.selectors.set(".poly-component__title, .ui-search-item__title, h2, h3", title);
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    card.selectors.set(".poly-component__ads-promotions, .ui-search-item__highlight-label, [class*='sponsor']", sponsored);
    card.selectors.set(".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']", shipping);
    card.selectors.set(".poly-component__catalog, .ui-search-item__catalog, [class*='catalog']", catalog);
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        return message.type === "truth-opportunity-register"
          ? { ok: true, body: { index: 0 } }
          : { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages[1].cards[0]).toMatchObject({
      title: "Legging Premium",
      price: 199.9,
      sponsored: true,
      catalogListing: null,
      fullShipping: null,
      freeShipping: null,
      rawText: "Legging Premium R$ 199,90 Patrocinado Frete gratis FULL Catalogo"
    });
  });

  it("rejeita candidatos sob wrappers ocultos e aceita a cadeia aninhada visivel", async () => {
    const target = opportunityTarget("hidden-wrapper-chain");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");

    const hiddenTitleWrapper = new FakeElement("div");
    hiddenTitleWrapper.setAttribute("aria-hidden", "true");
    const hiddenTitle = new FakeElement("h2");
    hiddenTitle.textContent = "Titulo oculto";
    hiddenTitleWrapper.append(hiddenTitle);
    const visibleTitleOuter = new FakeElement("div");
    const visibleTitleInner = new FakeElement("div");
    const visibleTitle = new FakeElement("h2");
    visibleTitle.textContent = "Titulo seguro";
    visibleTitleInner.append(visibleTitle);
    visibleTitleOuter.append(visibleTitleInner);
    card.append(hiddenTitleWrapper, visibleTitleOuter);
    card.selectorLists.set(".poly-component__title, .ui-search-item__title, h2, h3", [hiddenTitle, visibleTitle]);

    const price = new FakeElement("span");
    const currency = new FakeElement("span");
    currency.textContent = "R$ ";
    const hiddenFractionWrapper = new FakeElement("span");
    hiddenFractionWrapper.style.opacity = "0";
    const hiddenFraction = new FakeElement("span");
    hiddenFraction.textContent = "1";
    hiddenFractionWrapper.append(hiddenFraction);
    const visibleFractionOuter = new FakeElement("span");
    const visibleFractionInner = new FakeElement("span");
    const visibleFraction = new FakeElement("span");
    visibleFraction.textContent = "249";
    visibleFractionInner.append(visibleFraction);
    visibleFractionOuter.append(visibleFractionInner);
    const separator = new FakeText(",");
    const hiddenCentsWrapper = new FakeElement("span");
    hiddenCentsWrapper.style.display = "none";
    const hiddenCents = new FakeElement("span");
    hiddenCents.textContent = "01";
    hiddenCentsWrapper.append(hiddenCents);
    const visibleCentsOuter = new FakeElement("span");
    const visibleCents = new FakeElement("span");
    visibleCents.textContent = "90";
    visibleCentsOuter.append(visibleCents);
    price.append(currency, hiddenFractionWrapper, visibleFractionOuter);
    price.appendChild(separator);
    price.append(hiddenCentsWrapper, visibleCentsOuter);
    price.selectorLists.set(".andes-money-amount__fraction, .price-tag-fraction", [hiddenFraction, visibleFraction]);
    price.selectorLists.set(".andes-money-amount__cents, .price-tag-cents", [hiddenCents, visibleCents]);
    card.append(price);
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);

    const hiddenSponsoredWrapper = new FakeElement("div");
    hiddenSponsoredWrapper.setAttribute("hidden", "");
    const hiddenSponsored = new FakeElement("span");
    hiddenSponsored.textContent = "Patrocinado";
    hiddenSponsoredWrapper.append(hiddenSponsored);
    const hiddenShippingWrapper = new FakeElement("div");
    hiddenShippingWrapper.style.display = "none";
    const hiddenShipping = new FakeElement("span");
    hiddenShipping.textContent = "Frete gratis FULL";
    hiddenShippingWrapper.append(hiddenShipping);
    const visibleCatalogOuter = new FakeElement("div");
    const visibleCatalogInner = new FakeElement("div");
    const visibleCatalog = new FakeElement("span");
    visibleCatalog.textContent = "Catalogo";
    visibleCatalogInner.append(visibleCatalog);
    visibleCatalogOuter.append(visibleCatalogInner);
    card.append(hiddenSponsoredWrapper, hiddenShippingWrapper, visibleCatalogOuter);
    card.selectors.set(
      ".poly-component__ads-promotions, .ui-search-item__highlight-label, [class*='sponsor']",
      hiddenSponsored
    );
    card.selectors.set(
      ".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']",
      hiddenShipping
    );
    card.selectors.set(
      ".poly-component__catalog, .ui-search-item__catalog, [class*='catalog']",
      visibleCatalog
    );

    const messages: any[] = [];
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        return message.type === "truth-opportunity-register"
          ? { ok: true, body: { index: 0 } }
          : { ok: true, body: { captured: 1, nextIndex: 1, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages[1].cards[0]).toMatchObject({
      title: "Titulo seguro",
      price: 249.9,
      sponsored: null,
      catalogListing: null,
      fullShipping: null,
      freeShipping: null,
      rawText: "Titulo seguro R$ 249,90 Catalogo"
    });
  });

  it("retoma pelo background sem ler ou gravar estado local de oportunidade", async () => {
    const target = opportunityTarget("resume-flow");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    const price = new FakeElement("span");
    price.textContent = "R$ 129,90";
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    const messages: any[] = [];
    const harness = createContentHarness({
      hash: "",
      pathname: "/legging-suplex",
      cards: [card],
      sendMessage: async (message) => {
        messages.push(message);
        if (message.type === "truth-opportunity-resume") return { ok: true, body: { target, index: 1 } };
        return { ok: true, body: { captured: 0, nextIndex: 2, completed: false } };
      }
    });

    await harness.run();
    await flush();

    expect(messages.map((message) => message.type)).toEqual([
      "truth-opportunity-resume",
      "truth-opportunity-submit"
    ]);
    expect(messages[1]).toMatchObject({ queryIndex: 1, queryText: "legging suplex" });
    expect(harness.setCalls).toEqual([]);
    expect(harness.getCalls).not.toContain("truthOpportunityActiveFlow");
  });

  it("mantem o fluxo no background quando o callback falha para permitir retry", async () => {
    const target = opportunityTarget("retry-flow");
    const { card } = createCard("https://produto.mercadolivre.com.br/MLB-123-legging");
    const price = new FakeElement("span");
    price.textContent = "R$ 129,90";
    card.selectors.set(".andes-money-amount, .price-tag, [class*='price']", price);
    const harness = createContentHarness({
      hash: opportunityHash(target),
      pathname: "/legging-feminina",
      cards: [card],
      sendMessage: async (message) => message.type === "truth-opportunity-register"
        ? { ok: true, body: { index: 0 } }
        : { ok: false, error: "Falha segura. Tente novamente nesta mesma busca." }
    });

    await harness.run();
    await flush();

    expect(harness.setCalls).toEqual([]);
    expect(harness.removeCalls).toEqual([]);
    expect(harness.window.location.href).toContain("/legging-feminina");
    expect(harness.alerts).toEqual(["Falha segura. Tente novamente nesta mesma busca."]);
  });
});

describe("background da pesquisa publica de oportunidades", () => {
  const submittedCard = {
    id: "MLB123",
    permalink: "https://produto.mercadolivre.com.br/MLB-123-legging",
    title: "Legging feminina",
    price: 129.9,
    position: 1,
    sponsored: false,
    catalogListing: false,
    fullShipping: true,
    freeShipping: true,
    sellerId: null,
    rawText: "Legging feminina R$ 129,90"
  };

  function sender(url = "https://lista.mercadolivre.com.br/legging-feminina", tabId = 7) {
    return { id: "truth-extension", frameId: 0, url, tab: { id: tabId, url } };
  }

  function submit(target = opportunityTarget(), overrides: Record<string, unknown> = {}) {
    return {
      type: "truth-opportunity-submit",
      callbackUrl: target.callbackUrl,
      token: target.token,
      flowId: target.flowId,
      itemId: target.itemId,
      batchId: target.batchId,
      projectId: target.projectId,
      userId: target.userId,
      photoEvidenceHash: target.photoEvidenceHash,
      profileConfirmationHash: target.profileConfirmationHash,
      prerequisiteHash: target.prerequisiteHash,
      queryIndex: 0,
      queryText: target.queries[0].text,
      sourceUrl: "https://lista.mercadolivre.com.br/legging-feminina",
      capturedAt: new Date().toISOString(),
      cards: [submittedCard],
      ...overrides
    };
  }

  function backgroundHarness(fetchImpl?: (url: string, init: RequestInit) => Promise<any>) {
    let listener: ((message: any, sender: any, sendResponse: (response: any) => void) => boolean) | undefined;
    const fetchCalls: Array<{ url: string; init: RequestInit }> = [];
    const storage: Record<string, any> = {};
    const fetcher = async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      return fetchImpl ? fetchImpl(url, init) : { ok: true, json: async () => ({ captured: 1 }) };
    };
    vm.runInNewContext(configuredBackgroundSource, {
      // background.js carrega scan.js via importScripts no service worker; aqui o
      // alvo do teste e o handler de mensagens, entao o carregamento vira no-op.
      URL,
      Date,
      chrome: {
        runtime: {
          id: "truth-extension",
          onMessage: { addListener: (registered: typeof listener) => { listener = registered; } }
        },
        storage: {
          local: {
            get: async (key: string | string[]) => {
              const keys = Array.isArray(key) ? key : [key];
              return Object.fromEntries(keys.map((entry) => [entry, storage[entry]]));
            },
            set: async (value: Record<string, unknown>) => { Object.assign(storage, value); },
            remove: async (key: string | string[]) => {
              for (const entry of Array.isArray(key) ? key : [key]) delete storage[entry];
            }
          }
        }
      },
      fetch: fetcher
    });
    const dispatch = (message: any, from: any) => {
      const responses: any[] = [];
      const accepted = listener!(message, from, (response) => responses.push(response));
      return { accepted, responses };
    };
    return { dispatch, fetchCalls, storage };
  }

  async function register(harness: ReturnType<typeof backgroundHarness>, target = opportunityTarget(), from = sender()) {
    const result = harness.dispatch({ type: "truth-opportunity-register", target }, from);
    await flush();
    await flush();
    return result;
  }

  it("rejeita sender ausente, externo, subframe e URL divergente antes do fetch", async () => {
    const cases = [
      null,
      { ...sender(), id: "outra-extensao" },
      { ...sender(), frameId: 1 },
      sender("https://evil.example/legging-feminina"),
      sender("https://lista.mercadolivre.com.br/outra-consulta"),
      { ...sender(), url: "https://lista.mercadolivre.com.br/outra-consulta" }
    ];
    for (const invalidSender of cases) {
      const harness = backgroundHarness();
      const result = harness.dispatch({ type: "truth-opportunity-register", target: opportunityTarget() }, invalidSender);
      await flush();
      if (result.accepted) {
        expect(result.responses[0]).toMatchObject({ ok: false });
      }
      expect(harness.fetchCalls).toEqual([]);
    }
  });

  it("aceita URL canonica equivalente e envia bearer somente apos registrar o fluxo", async () => {
    const harness = backgroundHarness();
    const canonicalSender = sender("https://lista.mercadolivre.com.br/legging-feminina/?tracking=1#fragment");
    const registration = await register(harness, opportunityTarget(), canonicalSender);
    const delivery = harness.dispatch(submit(), canonicalSender);
    await flush();
    await flush();

    expect(registration.accepted).toBe(true);
    expect(registration.responses).toEqual([{ ok: true, body: { index: 0 } }]);
    expect(delivery.accepted).toBe(true);
    expect(delivery.responses).toEqual([{ ok: true, body: { captured: 1, nextIndex: 1, completed: false } }]);
    expect(harness.fetchCalls).toHaveLength(1);
    expect(harness.fetchCalls[0]).toMatchObject({
      url: "https://app.example/api/opportunities/items/item-1/browser-capture",
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer opportunity-secret"
        }
      }
    });
    expect(JSON.parse(String(harness.fetchCalls[0].init.body))).toMatchObject({
      flowId: "op-flow",
      queryIndex: 0,
      photoEvidenceHash: "a".repeat(64),
      profileConfirmationHash: "b".repeat(64),
      prerequisiteHash: "c".repeat(64),
      cards: [submittedCard]
    });
  });

  it("rejeita duas abas no mesmo fluxo e apos sucesso retoma a mesma aba no indice salvo", async () => {
    const initialNow = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(initialNow);
    try {
      const harness = backgroundHarness();
      const target = opportunityTarget();
      await register(harness, target);
      const otherTab = await register(harness, target, sender(undefined, 8));
      const delivery = harness.dispatch(submit(), sender());
      await flush();
      await flush();
      const reloadUrl = "https://lista.mercadolivre.com.br/legging-suplex";
      clock.mockReturnValue(initialNow + 1000);
      const resumed = await register(harness, target, sender(reloadUrl));

      expect(otherTab.responses[0]).toMatchObject({ ok: false });
      expect(delivery.responses[0]).toMatchObject({ ok: true, body: { nextIndex: 1 } });
      expect(resumed.responses).toEqual([{ ok: true, body: { index: 1 } }]);
    } finally { clock.mockRestore(); }
  });

  it("bloqueia submit duplicado enquanto o callback esta em voo", async () => {
    let resolveFetch!: (value: any) => void;
    const harness = backgroundHarness(() => new Promise((resolvePromise) => { resolveFetch = resolvePromise; }));
    await register(harness);
    const first = harness.dispatch(submit(), sender());
    await flush();
    const duplicate = harness.dispatch(submit(), sender());
    await flush();

    expect(harness.fetchCalls).toHaveLength(1);
    expect(duplicate.responses[0]).toMatchObject({ ok: false });
    resolveFetch({ ok: true, json: async () => ({ captured: 1 }) });
    await flush();
    await flush();
    expect(first.responses[0]).toMatchObject({ ok: true });
  });

  it("novo fluxo aposenta o anterior e conclusao antiga nao altera o novo lock", async () => {
    let resolveOld!: (value: any) => void;
    const harness = backgroundHarness(() => new Promise((resolvePromise) => { resolveOld = resolvePromise; }));
    const oldTarget = opportunityTarget("old-flow");
    await register(harness, oldTarget);
    const oldDelivery = harness.dispatch(submit(oldTarget), sender());
    await flush();
    const nextTarget = opportunityTarget("new-flow");
    const nextRegistration = await register(harness, nextTarget, sender(undefined, 8));

    expect(nextRegistration.responses).toEqual([{ ok: true, body: { index: 0 } }]);
    expect(harness.storage["truthOpportunity:old-flow"]).toBeUndefined();
    resolveOld({ ok: true, json: async () => ({ captured: 1 }) });
    await flush();
    await flush();
    expect(oldDelivery.responses[0]).toMatchObject({ ok: false });
    expect(harness.storage.truthOpportunityActiveLock).toMatchObject({ flowId: "new-flow", tabId: 8, queryIndex: 0 });
  });

  it("libera inFlight apos falha para permitir retry no mesmo indice", async () => {
    let attempt = 0;
    const harness = backgroundHarness(async () => {
      attempt += 1;
      return attempt === 1
        ? { ok: false, status: 503, json: async () => ({ error: "indisponivel" }) }
        : { ok: true, json: async () => ({ captured: 1 }) };
    });
    await register(harness);
    const failed = harness.dispatch(submit(), sender());
    await flush();
    await flush();
    const retried = harness.dispatch(submit(), sender());
    await flush();
    await flush();

    expect(failed.responses[0]).toMatchObject({ ok: false });
    expect(retried.responses[0]).toMatchObject({ ok: true, body: { nextIndex: 1 } });
    expect(harness.fetchCalls).toHaveLength(2);
  });

  it("rejeita callback, card e limites numericos invalidos", async () => {
    const invalidMessages = [
      submit(undefined, { callbackUrl: "https://evil.example/callback" }),
      submit(undefined, { cards: [] }),
      submit(undefined, { cards: [{ ...submittedCard, sales: 10 }] }),
      submit(undefined, { cards: [{ ...submittedCard, permalink: "https://evil.example/MLB-123" }] }),
      submit(undefined, { cards: [{ ...submittedCard, position: 0 }] }),
      submit(undefined, { cards: [{ ...submittedCard, position: 61 }] }),
      submit(undefined, { cards: [{ ...submittedCard, price: -1 }] }),
      submit(undefined, { cards: [{ ...submittedCard, price: 1_000_000.01 }] })
    ];
    for (const message of invalidMessages) {
      const harness = backgroundHarness();
      await register(harness);
      const result = harness.dispatch(message, sender());
      await flush();
      expect(result.accepted).toBe(false);
      expect(harness.fetchCalls).toEqual([]);
      expect(harness.storage.truthOpportunityActiveLock).toMatchObject({ queryIndex: 0, inFlight: false });
    }
  });

  it("raw source fechado nao encaminha callback de oportunidade", () => {
    let listener: ((message: any, sender: unknown, sendResponse: (response: any) => void) => boolean) | undefined;
    vm.runInNewContext(backgroundSource, {
      URL,
      chrome: { runtime: { onMessage: { addListener: (registered: typeof listener) => { listener = registered; } } } },
      fetch: vi.fn()
    });

    expect(listener!({
      type: "truth-opportunity-submit",
      callbackUrl: "https://app.example/api/opportunities/items/item-1/browser-capture",
      itemId: "item-1",
      token: "secret"
    }, null, () => {})).toBe(false);
  });
});

it("declara a versao exata do modo de oportunidades", () => {
  expect(contentSource).toContain("tmOpportunityInit");
  expect(contentSource).toContain("truth-opportunity-submit");
  expect(backgroundSource).toContain('message.type === "truth-opportunity-submit"');
  expect(manifest.version).toBe("2.3.0");
  expect(manifest.host_permissions).toEqual(expect.arrayContaining([
    "http://localhost:3000/*",
    "http://127.0.0.1:3000/*"
  ]));
});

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
