"use client";
import { useEffect, useId, useState } from "react";
import { Truck } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { MlCategoryTree } from "@/components/MlCategoryTree";
import { money } from "@/lib/utils";
import {
  suggestCategory,
  priceInReais,
  type Offer,
  type Scenario,
  type MeetingQuote,
  type ShippingOptions
} from "@/lib/sales-meeting";
import type { MlCategorySuggestion } from "@/lib/ml-pricing-category";

import { defaultPackage, meetingPackage } from "@/lib/meeting-package";
import { type Listing } from "@/lib/meeting-project";
export { defaultListing, shippingLabel, type Listing } from "@/lib/meeting-project";
type Options = { key: string; items: MlCategorySuggestion[]; error?: string };
type QuoteState = { key: string; scope: string; options: Record<string, ShippingOptions>; error: string };
class TemporaryFailure extends Error {}
export async function post(path: string, body: unknown, signal: AbortSignal) {
  if (!path.includes("category-search") && !path.includes("cotacao")) return request(path, body, signal);
  if (running >= 3) await new Promise<void>((resolve) => queue.push(resolve));
  else running++;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 25000);
  try {
    if (signal.aborted) throw new DOMException("Cancelado", "AbortError");
    return await request(path, body, controller.signal);
  } catch (error) {
    if (controller.signal.aborted && !signal.aborted)
      throw new Error("A consulta demorou para responder. Tente novamente.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}
let running = 0;
const queue: Array<() => void> = [];
async function request(path: string, body: unknown, signal: AbortSignal) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401) throw new Error("Sessão expirada. Entre novamente no AutomaTruth.");
  if ([500, 503, 504].includes(response.status) || (response.status === 502 && path.includes("cotacao")))
    throw new TemporaryFailure(result?.error || "Serviço indisponível. Tente novamente.");
  if (!response.ok || !result || result.ok === false)
    throw new Error(result?.error || "Serviço indisponível. Tente novamente.");
  return result;
}

export function useMeetingQuotes(s: Scenario, offers: Offer[], listing: Listing) {
  const [options, setOptions] = useState<Options>();
  const [state, setState] = useState<QuoteState>();
  const [attempt, retry] = useState(0);
  const alternate = listing.categoryQuery.trim();
  const picked = listing.manual ? null : listing.treeCategory;
  const query = listing.manual || picked ? "" : alternate || s.name.trim();
  const byCode = /^MLB\d{1,12}$/i.test(alternate);
  const searchKey = JSON.stringify([query, byCode, attempt]);
  useEffect(() => {
    if (query.length < 3) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function search(retryOnce: boolean) {
      try {
        const data = await post("/api/ml/category-search", { query, byCode }, controller.signal);
        if (!Array.isArray(data.suggestions))
          throw new Error("Resposta de categorias inválida. Tente novamente.");
        if (!controller.signal.aborted) setOptions({ key: searchKey, items: data.suggestions });
      } catch (e) {
        if (controller.signal.aborted) return;
        if (retryOnce && (e instanceof TypeError || e instanceof TemporaryFailure)) {
          timer = setTimeout(() => search(false), 800);
          return;
        }
        const error =
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : "Sem comunicação com o AutomaTruth. Confira a conexão e tente novamente.";
        setOptions({ key: searchKey, items: [], error });
      }
    }
    timer = setTimeout(() => search(true), 550);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchKey, byCode]);
  const items = picked ? [picked] : options?.key === searchKey ? options.items : undefined;
  const category =
    items?.find((i) => i.categoryId === listing.categoryId) ?? suggestCategory(query, items || []);
  const parcel = meetingPackage(listing, s.name, category?.categoryName);
  const { weightG, heightCm, widthCm, lengthCm } = parcel.values;
  const { free, listingTypeId } = listing;
  const prices = [
    ...new Set(
      [s.price, ...offers.map((o) => o.price)].map(priceInReais).filter((p): p is number => p !== null)
    )
  ];
  const ready =
    category && [weightG, heightCm, widthCm, lengthCm].every((n) => /^\d+$/.test(n) && Number(n) > 0);
  const scope =
    ready && prices.length
      ? JSON.stringify({
          categoryId: category.categoryId,
          weightG: +weightG,
          heightCm: +heightCm,
          widthCm: +widthCm,
          lengthCm: +lengthCm,
          listingTypeId,
          attempt,
          base: priceInReais(s.price)
        })
      : "";
  const key = scope ? JSON.stringify(prices) : "";
  const available = state?.scope === scope ? state.options : {};
  const shipping: Record<string, ShippingOptions> = {};
  for (const price of prices) if (available[price]) shipping[price] = available[price];
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    // Preços de referência entram por clique, sem esperar a pausa de digitação do preço de venda.
    const { attempt: _, base, ...params } = JSON.parse(scope);
    const timer = setTimeout(async () => {
      const options = { ...shipping };
      let error = "";
      for (const price of prices) {
        if (controller.signal.aborted) return;
        if (options[price]) continue;
        try {
          const quote = () => post(
            "/api/pre-venda/cotacao",
            { ...params, price, compareShipping: true, free: true },
            controller.signal
          );
          const data = await quote().catch(async (failure) => {
            if (controller.signal.aborted || !(failure instanceof TypeError || failure instanceof TemporaryFailure))
              throw failure;
            await new Promise((resolve) => setTimeout(resolve, 600));
            if (controller.signal.aborted) throw failure;
            return quote();
          });
          options[price] = { free: data.free ?? data.quote ?? null, standard: data.standard ?? null };
        } catch (e) {
          error = e instanceof Error && !(e instanceof TypeError) ? e.message : "Falha na cotação. Confira a conexão.";
        }
        if (!controller.signal.aborted) setState({ key, scope, options: { ...options }, error });
      }
    }, shipping[base] ? 0 : 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Cada rodada reaproveita o que já estava cotado ao mudar a lista de referências.
  }, [key, scope]);
  const live = state?.key === key && state.scope === scope ? state : undefined;
  const rows: Record<string, MeetingQuote> = {};
  let incomplete = false;
  for (const [price, pair] of Object.entries(shipping)) {
    const row = free || pair.free?.required ? pair.free : pair.standard;
    if (row) rows[price] = row;
    if (!pair.free || (!pair.standard && !pair.free.required)) incomplete = true;
  }
  const message =
    !picked && query.length < 3
      ? "Digite o nome do produto para sugerir a categoria."
      : !items
        ? "Buscando categoria…"
        : !picked && options?.error
          ? options.error
          : items.length && !category
            ? "Há categorias parecidas. Escolha o departamento para cotar."
            : !category
              ? byCode
                ? "Confira o código de uma categoria que aceite anúncios."
                : "O ML não sugeriu categorias para esse termo. Busque por outro nome ou código de categoria."
              : !ready
                ? "Confira as medidas da embalagem."
                : !key
                  ? "Informe um preço para cotar."
                  : live?.error ||
                    (incomplete
                      ? "Faltou cotar uma das opções de frete."
                      : Object.keys(rows).length < prices.length
                        ? "Cotando no Mercado Livre…"
                        : "");
  return {
    items,
    parcel,
    category,
    rows,
    options: shipping,
    message,
    retry: () => retry((n) => n + 1),
    failed: incomplete || !!live?.error || items?.length === 0
  };
}

export function ShippingChoice({ listing, update, quotes, price, balanceFor }: MarketplaceProps) {
  const name = useId();
  const options = quotes.options[priceInReais(price) ?? -1];
  const required = !!options?.free?.required;
  const covered = !!options?.standard?.byMeli;
  const standardTitle = covered || (!listing.manual && !options) ? "Frete padrão" : "Comprador paga";
  const standardDetail = required
    ? "Indisponível"
    : covered
      ? "Comprador ou ML"
      : options?.standard
        ? "Na compra"
        : "A confirmar";
  const difference = options?.free && options.standard ? options.free.freight - options.standard.freight : 0;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="flex w-full flex-wrap items-center justify-between gap-x-2 text-sm">
        <span className="flex items-center gap-2 font-semibold">
          <Truck size={17} />
          Frete do anúncio
        </span>
        {!listing.manual && <span className="text-xs text-muted">Custo estimado do vendedor</span>}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map((free) => {
          const row = free ? options?.free : options?.standard;
          const balance = row && balanceFor?.(row);
          const selected = (required || listing.free) === free;
          const blocked = required && !free;
          return (
            <label
              key={String(free)}
              className={
                "flex min-w-0 flex-col rounded-control border p-3 text-sm focus-within:ring-2 focus-within:ring-info " +
                (blocked
                  ? "cursor-not-allowed border-line text-muted"
                  : selected
                    ? "cursor-pointer border-accent bg-[rgb(var(--accent-rgb)/.07)]"
                    : "cursor-pointer border-[var(--line-neutral)] hover:bg-panel-inset")
              }
            >
              <span className="flex flex-1 items-start justify-between gap-1 font-medium">
                {free ? "Frete grátis" : standardTitle}
                <input
                  type="radio"
                  name={name}
                  value={free ? "free" : "standard"}
                  checked={selected}
                  disabled={blocked}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                  onChange={() => update({ ...listing, free })}
                />
              </span>
              {!listing.manual && (
                <>
                  <span className="mt-1 text-xs text-muted">
                    {free ? (required ? "Obrigatório" : "Pelo vendedor") : standardDetail}
                  </span>
                  <strong
                    className={
                      "mt-1 tabular-nums " +
                      (selected ? "text-green-text " : "") +
                      (row ? "text-xl" : "text-sm")
                    }
                  >
                    {row ? money(row.freight) : options && !blocked ? "Sem cotação" : "—"}
                  </strong>
                  {balance != null && (
                    <span className="mt-2 border-t border-line pt-2 text-xs tabular-nums">
                      {balance < 0 ? "Falta " : "Sobra "}
                      <b className="whitespace-nowrap">{money(Math.abs(balance))}</b>
                    </span>
                  )}
                </>
              )}
            </label>
          );
        })}
      </div>
      {!listing.manual && options && (
        <p className="text-xs leading-relaxed text-muted">
          {required ? (
            "Para este preço, a simulação considera o frete grátis obrigatório."
          ) : (
            <>
              {difference !== 0 && (
                <b className="text-ink">
                  {money(Math.abs(difference))} a menos por envio{" "}
                  {difference > 0
                    ? covered
                      ? "com frete padrão"
                      : "se o comprador pagar"
                    : "com frete grátis"}
                  .{" "}
                </b>
              )}
              {covered ? "O benefício do ML depende do CEP." : "O frete do comprador varia por CEP."}
            </>
          )}
        </p>
      )}
    </fieldset>
  );
}

type MarketplaceProps = {
  listing: Listing;
  update: (v: Listing) => void;
  quotes: ReturnType<typeof useMeetingQuotes>;
  price: string;
  balanceFor?: (row: MeetingQuote) => number | undefined;
};
export function MeetingMarketplace({ listing, update, quotes, price, balanceFor }: MarketplaceProps) {
  const row = quotes.rows[priceInReais(price) ?? -1];
  const [editing, setEditing] = useState(false);
  const { values, label, generic } = quotes.parcel;
  const estimated = listing.packageMode === "auto";
  return (
    <div className="space-y-3 border-t border-line pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Mercado Livre</strong>
        <button
          className="text-xs text-muted underline underline-offset-4 hover:text-ink"
          onClick={() => update({ ...listing, manual: !listing.manual })}
        >
          {listing.manual ? "Voltar à cotação automática" : "Ajustar manualmente"}
        </button>
      </div>
      {!listing.manual && (
        <>
          <div className="grid grid-cols-[minmax(112px,2fr)_minmax(0,3fr)] gap-2">
            <label>
              Anúncio
              <Select
                aria-label="Anúncio"
                className="mt-1"
                value={listing.listingTypeId}
                onChange={(e) => update({ ...listing, listingTypeId: e.target.value })}
              >
                <option value="gold_special">Clássico</option>
                <option value="gold_pro">Premium</option>
              </Select>
            </label>
            <label className="min-w-0">
              {listing.treeCategory ? "Categoria escolhida" : "Categoria sugerida"}
              <Select
                aria-label={listing.treeCategory ? "Categoria escolhida" : "Categoria sugerida"}
                className="mt-1"
                disabled={!!listing.treeCategory || !quotes.items?.length}
                value={quotes.category?.categoryId || ""}
                onChange={(e) => update({ ...listing, categoryId: e.target.value })}
              >
                {!quotes.category && (
                  <option value="" disabled>
                    Selecione
                  </option>
                )}
                {quotes.items?.map((i) => (
                  <option key={i.categoryId} value={i.categoryId}>
                    {i.categoryName +
                      (quotes.items?.filter((c) => c.categoryName === i.categoryName).length === 1
                        ? ""
                        : " · " + i.categoryPath[0]?.name + " · " + i.categoryId)}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {quotes.category && (
            <details className="text-xs leading-relaxed text-muted">
              <summary className="cursor-pointer hover:text-ink">
                {quotes.category.categoryPath.at(-2)?.name || quotes.category.categoryName} ·{" "}
                {quotes.category.categoryId}
              </summary>
              <p>{quotes.category.categoryPath.map((c) => c.name).join(" › ")}</p>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <MlCategoryTree
              onSelect={(category) => {
                setEditing(false);
                update({
                  ...listing,
                  treeCategory: category,
                  categoryId: category.categoryId,
                  categoryQuery: ""
                });
              }}
            />
            {listing.treeCategory ? (
              <button
                type="button"
                className="underline"
                onClick={() => update({ ...listing, treeCategory: null, categoryId: "" })}
              >
                Voltar às sugestões
              </button>
            ) : (
              !editing &&
              !listing.categoryQuery &&
              quotes.items?.length !== 0 && (
                <button type="button" className="underline" onClick={() => setEditing(true)}>
                  Buscar outra categoria
                </button>
              )
            )}
          </div>
          {!listing.treeCategory && (editing || listing.categoryQuery || quotes.items?.length === 0) && (
            <div className="flex items-end gap-2">
              <label className="flex-1">
                Buscar categoria por nome ou código MLB
                <Input
                  className="mt-1"
                  placeholder="Nome ou código da categoria"
                  value={listing.categoryQuery}
                  onChange={(e) => {
                    setEditing(true);
                    update({ ...listing, categoryQuery: e.target.value, categoryId: "" });
                  }}
                />
              </label>
              {listing.categoryQuery && (
                <Button
                  variant="ghost"
                  className="px-2 text-xs"
                  onClick={() => {
                    setEditing(false);
                    update({ ...listing, categoryQuery: "", categoryId: "" });
                  }}
                >
                  Usar produto
                </Button>
              )}
            </div>
          )}
          {!quotes.category && quotes.items && quotes.items.length > 1 && (
            <div className="space-y-1">
              {quotes.items.map((item) => (
                <button
                  key={item.categoryId}
                  className="block w-full rounded-lg border border-line px-2 py-1.5 text-left hover:bg-panel-inset"
                  onClick={() => update({ ...listing, categoryId: item.categoryId })}
                >
                  {item.categoryPath.map((c) => c.name).join(" › ") || item.categoryName} · {item.categoryId}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <ShippingChoice {...{ listing, update, quotes, price, balanceFor }} />
      {!listing.manual && (
        <>
          {quotes.message && (
            <div role="status" className="text-sm">
              {quotes.message}{" "}
              {quotes.failed && (
                <Button variant="ghost" className="h-8 underline" onClick={quotes.retry}>
                  Tentar de novo
                </Button>
              )}
            </div>
          )}
          {(quotes.category || !estimated) && (
            <details className="rounded-control bg-panel-inset px-3 text-xs">
              <summary className="cursor-pointer py-3 font-medium">
                {label}
                <span className="ml-2 font-normal text-muted">{values.weightG} g · Ajustar</span>
              </summary>
              <div className="text-muted">
                {values.weightG} g · {values.heightCm} × {values.widthCm} × {values.lengthCm} cm
                {row?.weight ? " · Peso faturável " + row.weight + " g" : ""}
              </div>
              <div className="my-2 grid grid-cols-2 gap-2">
                {(["weightG", "heightCm", "widthCm", "lengthCm"] as const).map((k, i) => (
                  <label key={k}>
                    {["Peso (g)", "Altura (cm)", "Largura (cm)", "Comprimento (cm)"][i]}
                    <Input
                      inputMode="numeric"
                      value={values[k]}
                      onChange={(e) =>
                        update({ ...listing, ...values, packageMode: "manual", [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <p className="pb-3 leading-relaxed text-muted">
                Use o peso e as medidas do pacote pronto para envio, se disponíveis.
                {!estimated && (
                  <button
                    type="button"
                    className="mt-2 block font-medium text-ink underline underline-offset-2"
                    onClick={() => update({ ...listing, ...defaultPackage })}
                  >
                    Usar estimativa automática
                  </button>
                )}
              </p>
            </details>
          )}
          {estimated && quotes.category && (
            <p className={"text-xs leading-relaxed " + (generic ? "text-warn" : "text-muted")}>
              {generic ? "Estimativa genérica. Detalhe o nome do produto. " : ""}A embalagem real pode alterar
              o frete e a margem.
            </p>
          )}
          {row && (
            <details className="text-xs leading-relaxed text-muted">
              <summary className="cursor-pointer hover:text-ink">
                Comissão {row.commission}% · Tarifa fixa {money(row.fee)}
              </summary>
              <p>Conta da Truth · reputação verde · postagem em agência</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
