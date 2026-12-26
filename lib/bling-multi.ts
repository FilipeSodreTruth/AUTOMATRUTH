import { blingFetch } from "./bling-client";
import { findBlingProductIdByCode } from "./bling-products";
import {
  findBlingProductStore,
  listBlingSalesChannels,
  updateBlingProductStorePrice,
} from "./bling-product-stores";
import type { Marketplace } from "./marketplace-pricing";
export class LinkError extends Error {}

type Target = { project: string; store: number; product: number };
type Ad = {
  id: number;
  status: number;
  produto: { id: number };
  anuncioLoja: { id: string };
  preco: { valor: number; promocional?: number };
  variacoes?: { id: number }[];
};
type Summary = { id: number; situacao: number };
function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}
function cents(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1000000) throw new LinkError("Preço inválido no Bling.");
  const rounded = Math.round(value * 100);
  if (Math.abs(rounded - value * 100) > 0.000001) throw new LinkError("Preço com frações de centavo no Bling.");
  return rounded;
}
function failure(status: number) {
  return new LinkError(
    status === 403
      ? "Sem permissão para anúncios no aplicativo Bling."
      : status === 429
        ? "Limite do Bling atingido. Aguarde antes de conferir."
        : "Falha na consulta de anúncios do Bling.",
  );
}
async function readListing({ project, store, product }: Target) {
  const query = { tipoIntegracao: "MercadoLivre", idLoja: store };
  const found: Summary[] = [];
  for (const situacao of [1, 4]) {
    const res = await blingFetch<{ data: Summary[] | Summary }>(
      "/anuncios",
      { query: { ...query, situacao, idProduto: product, pagina: 1, limite: 100 } },
      project,
    );
    if (!res.ok || !res.body?.data) throw failure(res.status);
    const ads = Array.isArray(res.body.data) ? res.body.data : [res.body.data];
    if (ads.some((a) => !validId(a.id) || a.situacao !== situacao))
      throw new LinkError("Resultado de anúncios inconsistente.");
    found.push(...ads);
  }
  if (found.length !== 1)
    throw new LinkError(
      found.length
        ? "Mais de um anúncio encontrado. Revise os vínculos."
        : "Nenhum anúncio publicado ou pausado para o produto.",
    );
  const id = found[0].id;
  const res = await blingFetch<{ data: Ad }>("/anuncios/" + id, { query }, project);
  if (!res.ok) throw failure(res.status);
  const ad = res.body?.data;
  if (
    ad?.id !== id ||
    ad.status !== found[0].situacao ||
    ad.produto?.id !== product ||
    !/^MLB-?\d+$/.test(ad.anuncioLoja?.id)
  )
    throw new LinkError("Anúncio, produto ou situação divergente.");
  return {
    id,
    code: ad.anuncioLoja.id,
    status: ad.status,
    normal: cents(ad.preco.valor),
    promo: cents(ad.preco.promocional ?? 0),
    variants: (ad.variacoes ?? []).map((v) => v.id).sort((a, b) => a - b),
  };
}
export type Destination = {
  project: string;
  store: number;
  market: Marketplace;
  members: { sku: string; id: string | null }[];
};
export type Change = {
  sku: string;
  product: number;
  id: string;
  code: string;
  state: string;
  before: number;
  after: number;
  variants: number[];
};

function rejectOffer(promo: number) {
  if (promo !== 0) throw new LinkError("Preço promocional no Bling. Revise a promoção antes de enviar.");
}

export async function inspect(dest: Destination, after: number): Promise<Change[]> {
  const { project, store, market, members } = dest;
  if (!validId(store) || !members.length || !validId(after) || after > 100_000_000) throw new LinkError("Destino ou preço inválido.");
  const channels = await listBlingSalesChannels(project);
  const channel = channels.find(c => c.id === String(store) && c.situacao === 1);
  if (channel?.tipo?.toLowerCase().replace(/[^a-z]/g, "") !== market.replace("_", "")) {
    throw new LinkError("Confira a loja e o tipo do canal no Bling.");
  }
  const products: number[] = [];
  for (const member of members) {
    if (!member.sku.trim()) throw new LinkError("Confira os SKUs da família.");
    const id = await findBlingProductIdByCode(member.sku, project);
    if (!id || products.includes(id) || (member.id != null && String(id) !== member.id)) {
      throw new LinkError("Confira SKU e ID no Bling para " + member.sku + ".");
    }
    products.push(id);
  }
  if (market === "mercado_livre") {
    const product = products[0];
    const ad = await readListing({ project, store, product });
    rejectOffer(ad.promo);
    // O Bling não garante a equivalência dos dois conjuntos de IDs. Nunca usar a ordem.
    const variants = products.slice(1).sort((a, b) => a - b);
    if (JSON.stringify(variants) !== JSON.stringify(ad.variants)) {
      throw new LinkError("Variações do anúncio não correspondem aos produtos do Bling.");
    }
    return [{ sku: members[0].sku, id: String(ad.id), code: ad.code, product,
      state: ad.status === 4 ? "Pausado" : "Publicado", before: ad.normal, after, variants }];
  }
  const result: Change[] = [];
  for (const [i, product] of products.entries()) {
    const lookup = await findBlingProductStore(project, product, store);
    const sku = members[i].sku;
    if (lookup.status !== "found" || !lookup.binding.codigo?.trim()) {
      throw new LinkError("Vínculo ausente ou ambíguo para " + sku + ".");
    }
    const binding = lookup.binding;
    rejectOffer(cents(binding.precoPromocional ?? 0));
    result.push({ sku, product, id: binding.id, code: binding.codigo,
      state: "Multiloja", before: cents(binding.preco), after, variants: [] });
  }
  return result;
}

// Recebe somente o plano reconstituído no servidor. Relê o destino antes de cada PUT.
export async function applyChanges(dest: Destination, changes: Change[], beforeWrite: () => Promise<void>) {
  const { project, store, market } = dest;
  for (const c of changes) {
    if (c.before === c.after) continue;
    if (market === "mercado_livre") {
      const target = { project, store, product: c.product };
      const matches = (ad: Awaited<ReturnType<typeof readListing>>, price: number) =>
        String(ad.id) === c.id && ad.code === c.code && ad.normal === price && ad.promo === 0 &&
        (ad.status === 4 ? "Pausado" : "Publicado") === c.state && JSON.stringify(ad.variants) === JSON.stringify(c.variants);
      if (!matches(await readListing(target), c.before)) throw new LinkError("Anúncio alterado após a prévia.");
      const common = { loja: { id: store }, integracao: { tipo: "MercadoLivre" }, preco: { valor: c.after / 100 } };
      await beforeWrite();
      const res = await blingFetch("/anuncios/" + c.id, {
        method: "PUT", retry: false,
        body: {
          ...common, produto: { id: c.product }, anuncioLoja: { id: c.code },
          ...(c.variants.length ? { variacoes: c.variants.map(id => ({ ...common, produto: { id } })) } : {})
        }
      }, project);
      if (!res.ok || !matches(await readListing(target), c.after)) throw new LinkError("Confira o anúncio no Bling.");
    } else {
      const now = await findBlingProductStore(project, c.product, store);
      if (now.status !== "found" || now.binding.id !== c.id || now.binding.codigo !== c.code ||
          cents(now.binding.preco) !== c.before || cents(now.binding.precoPromocional ?? 0) !== 0) {
        throw new LinkError("Vínculo alterado após a prévia.");
      }
      await beforeWrite();
      await updateBlingProductStorePrice({ projectId: project, binding: now.binding, approvedPriceCents: c.after });
    }
  }
}
