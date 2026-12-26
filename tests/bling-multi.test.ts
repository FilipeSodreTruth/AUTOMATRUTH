import { beforeEach, expect, it, vi } from "vitest";
import { inspect, applyChanges } from "@/lib/bling-multi";
const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/bling-client", () => ({ blingFetch: api }));

const ml = { project: "p", store: 5, market: "mercado_livre" as const, members: [{ sku: "TEST", id: "55" }] };
const shop = { ...ml, market: "shopee" as const, members: [...ml.members, { sku: "P", id: "56" }] };
let current = 115;
let promo = 0;
let state = 4;
let duplicate = false;
let noVariant = false;
let adVariants: number[] = [];
let linked = true;
const updates = () => api.mock.calls.filter(c => c[1].method);
beforeEach(() => {
  current = 115;
  promo = 0;
  state = 4;
  duplicate = noVariant = false;
  linked = true;
  adVariants = [];
  const prices: Record<number, number> = { 55: 100, 56: 101 };
  api.mockReset().mockImplementation(async (path, { query, method, body }, project) => {
    expect(project).toBe("p");
    const res = (data: unknown) => ({ ok: true, status: 200, body: { data } });
    if (path === "/canais-venda") return res([{ id: 5, descricao: "Loja", tipo: linked ? "MercadoLivre" : "Shopee", situacao: 1 }]);
    if (path === "/produtos") return res([{ id: query.codigo === "TEST" ? 55 : 56, codigo: query.codigo }]);
    if (path === "/anuncios") {
      expect(query).toMatchObject({ idLoja: 5, idProduto: 55, tipoIntegracao: "MercadoLivre" });
      return res(state === query.situacao || duplicate ? [{ id: query.situacao + 40, situacao: query.situacao }] : []);
    }
    if (path.startsWith("/anuncios/")) {
      if (method === "PUT") { current = body.preco.valor; return res({}); }
      return res({ id: 40 + state, status: state, produto: { id: 55 }, anuncioLoja: { id: "MLB1234" },
        preco: { valor: current, promocional: promo }, variacoes: adVariants.map(id => ({ id })) });
    }
    if (path === "/produtos/lojas") {
      const id = query.idProduto;
      return res(noVariant && id === 56 ? [] : [{ id: id + 10, codigo: "S" + id, produto: { id }, loja: { id: 5 },
        preco: prices[id], precoPromocional: promo }]);
    }
    if (path.startsWith("/produtos/lojas/") && method === "PUT") {
      prices[body.produto.id] = body.preco;
      return res({});
    }
    throw Error(path);
  });
});

it("prévia do ML consulta publicados e pausados e o envio não toca na situação ou estoque", async () => {
  const plan = await inspect(ml, 10000);
  expect(plan[0]).toMatchObject({ state: "Pausado", code: "MLB1234", before: 11500, after: 10000 });
  expect(updates()).toHaveLength(0);
  await applyChanges(ml, plan, async () => {});
  expect(updates()).toEqual([["/anuncios/44", { method: "PUT", retry: false, body: {
    produto: { id: 55 }, loja: { id: 5 }, integracao: { tipo: "MercadoLivre" },
    anuncioLoja: { id: "MLB1234" }, preco: { valor: 100 }
  } }, "p"]]);
  expect(api.mock.calls.at(-1)?.[1].method).toBeUndefined();
});

it("não escolhe vínculo ambíguo, não substitui promoção nem adivinha variação", async () => {
  duplicate = true;
  await expect(inspect(ml, 10000)).rejects.toThrow(/um anúncio/);
  duplicate = false;
  promo = 70;
  await expect(inspect(ml, 10000)).rejects.toThrow(/promo/i);
  promo = 0;
  adVariants = [91];
  await expect(inspect({ ...ml, members: shop.members }, 10000)).rejects.toThrow(/ariaç/);
  expect(updates()).toHaveLength(0);
});

it("interrompe se mudou a situação ou o SKU diverge", async () => {
  const plan = await inspect(ml, 10000);
  state = 1;
  await expect(applyChanges(ml, plan, async () => {})).rejects.toThrow();
  await expect(inspect({ ...ml, members: [{ sku: "TEST", id: "99" }] }, 10000)).rejects.toThrow(/SKU/);
  expect(updates()).toHaveLength(0);
});

it("na Shopee exige todos os vínculos e aplica o mesmo preço à família", async () => {
  linked = false;
  noVariant = true;
  await expect(inspect(shop, 9693)).rejects.toThrow(/vínculo/i);
  noVariant = false;
  const plan = await inspect(shop, 9693);
  expect(updates()).toHaveLength(0);
  await applyChanges(shop, plan, async () => {});
  expect(updates().map(c => c[1].body.preco)).toEqual([96.93, 96.93]);
  expect(updates().map(c => c[0])).toEqual(["/produtos/lojas/65", "/produtos/lojas/66"]);
  const pending = await inspect(shop, 9693);
  await applyChanges(shop, pending, async () => {});
  expect(updates()).toHaveLength(2);
});

it("interrompe antes de escrever outra variação se a autorização mudou", async () => {
  linked = false;
  const plan = await inspect(shop, 9693);
  const guard = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("ajuste"));
  await expect(applyChanges(shop, plan, guard)).rejects.toThrow("ajuste");
  expect(updates()).toHaveLength(1);
  expect((await inspect(shop, 9693)).map(c => c.before)).toEqual([9693, 10100]);
});
