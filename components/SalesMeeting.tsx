"use client";

import { useCallback, useRef, useState } from "react";
import {
  Building2,
  ArrowRight,
  ChevronDown,
  Package,
  Plus,
  Presentation,
  FileDown,
  FolderOpen,
  Save
} from "lucide-react";
import { Kicker, Panel } from "@/components/hud";
import { Button, Input, Select } from "@/components/ui";
import { Comparison } from "./MeetingResult";
import { CatalogImport, CatalogPresentation, CatalogTable } from "./MeetingCatalog";
import { MeetingHistory } from "./MeetingHistory";
import { MeetingExtension } from "./MeetingExtension";
import { CatalogSearch, ResearchResults } from "./MeetingResearch";
import { mergeCapture } from "@/lib/meeting-research";
import { catalogProduct } from "@/lib/meeting-catalog";
import { MeetingAdvertising } from "./MeetingAdvertising";
import { MeetingCompany } from "@/components/MeetingCompany";
import { MeetingMarketplace, ShippingChoice } from "@/components/MeetingMarketplace";
import {
  cleanCnpj,
  emptyFiscal,
  suggestedMode,
  validCnpj,
  type Company,
  type Fiscal
} from "@/lib/meeting-tax";
import { MeetingSearch } from "@/components/MeetingSearch";
import { benchmark, references } from "@/lib/meeting-benchmark";
import { compareMarkets, salesPlan } from "@/lib/meeting-comparison";
import { MeetingComparison, ChannelCatalog } from "./MeetingComparison";
import { AmazonCosts, ChannelCosts, MeetingChannels } from "./MeetingChannels";
import { markets, type Market } from "@/lib/meeting-market";
import { CompetitorPrices, ListingComparison } from "./MeetingSimulation";
import { ProductQuotes, quoteKey, waiting, useCheckedPrices, type Pair } from "./MeetingQuotes";
import {
  analyze,
  changeName,
  commonAdvertising,
  newMeeting,
  newProduct,
  readMeeting,
  type Product,
  type Meeting,
  type Listing
} from "@/lib/meeting-project";
import { compareAt, priceInReais, type MeetingQuote, type Offer, type Scenario } from "@/lib/sales-meeting";
import { money } from "@/lib/utils";

const quote = (price: number) => price.toFixed(2).replace(".", ",");
const fields = {
  name: "Produto ou código",
  price: "Preço de venda (R$)",
  cost: "Custo do produto (R$)",
  tax: "Impostos efetivos (%)",
  commission: "Comissão (%)",
  freight: "Custo de envio do vendedor (R$)",
  packing: "Embalagem (R$)",
  returns: "Reserva para devoluções (R$)",
  extraRate: "Comissão adicional (%)",
  fee: "Tarifa fixa (R$)",
  other: "Outros por unidade (R$)",
  goal: "Margem desejada (%)"
};
function ReferenceForm({
  product,
  add,
  market
}: {
  market: Market;
  product: Product;
  add: (offer: Offer) => void;
}) {
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const amount = priceInReais(price);
  return (
    <Panel className="space-y-3 p-4">
      <h2 className="font-semibold">Preço do concorrente</h2>
      <p className="text-sm leading-relaxed text-muted">
        {market === "mercado_livre" ? (
          "Importe os anúncios ou informe o preço à mão. Confira a quantidade e os descontos."
        ) : (
          <>
            Encontre o mesmo produto em {markets[market]} e informe o preço de venda à vista. Confira a versão
            e a quantidade do kit.
          </>
        )}
      </p>
      {market === "mercado_livre" ? (
        <MeetingSearch name={product.scenario.name} offers={product.offers} add={add} />
      ) : (
        (market === "shopee" || market === "amazon") &&
        product.scenario.name && (
          <a
            className="inline-block text-sm underline"
            target="_blank"
            rel="noreferrer"
            href={
              (market === "amazon"
                ? "https://www.amazon.com.br/s?k="
                : "https://shopee.com.br/search?keyword=") + encodeURIComponent(product.scenario.name)
            }
          >
            Buscar na {markets[market]}
          </a>
        )
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!amount) return;
          add({ title: title.trim() || "Anúncio " + (product.offers.length + 1), price: quote(amount) });
          setPrice("");
          setTitle("");
        }}
      >
        <label className="w-32 text-sm">
          Preço (R$)
          <Input
            className="mt-1"
            inputMode="decimal"
            maxLength={24}
            placeholder="Ex. 29,90"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
        <label className="min-w-32 flex-1 text-sm">
          Loja (opcional)
          <Input
            className="mt-1"
            placeholder="Nome da loja"
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={!amount} className="w-full">
          Comparar preço <ArrowRight size={16} />
        </Button>
      </form>
    </Panel>
  );
}

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function SalesMeeting({ owner }: { owner?: string } = {}) {
  const [session, reset] = useState(() => ({ id: 0, initial: newMeeting(), notice: "" }));
  return (
    <Editor
      owner={owner}
      key={session.id}
      initial={session.initial}
      initialNotice={session.notice}
      replace={(initial, notice = "") => reset({ id: session.id + 1, initial, notice })}
    />
  );
}

function Editor({
  owner,
  initial,
  initialNotice,
  replace
}: {
  owner?: string;
  initial: Meeting;
  initialNotice: string;
  replace: (next: Meeting, notice?: string) => void;
}) {
  const [data, setData] = useState(initial);
  const [active, setActive] = useState(initial.products[0].id);
  const [quotesById, setQuotes] = useState<Record<number, Pair>>({});
  const [notice, setNotice] = useState(initialNotice);
  const [exporting, setExporting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const nextId = useRef(initial.products.length + 1);
  const report = useCallback(
    (id: number, pair: Pair) => setQuotes((current) => ({ ...current, [id]: pair })),
    []
  );
  const edit = (change: Partial<Meeting>) => setData((d) => ({ ...d, ...change }));
  const { products, fiscal, cnpj, client, market } = data;
  const ml = market === "mercado_livre";
  const [companyPage, setCompanyPage] = useState(!initial.fiscal.mode);
  const [showCompetitors, setShowCompetitors] = useState(false);
  const current = products.find((p) => p.id === active)!;
  const listing = current.listing;
  const hasCatalog = products.some((p) => !!p.catalog);
  const advertising = commonAdvertising(products);
  const newRate = advertising ?? "0";
  const empty =
    products.length === 1 &&
    JSON.stringify(current) === JSON.stringify(newProduct(current.id, current.scenario.ads));
  function setAdvertising(ads: string) {
    setData((d) => ({
      ...d,
      products: d.products.map((p) => ({ ...p, scenario: { ...p.scenario, ads } }))
    }));
  }
  const [section, setSection] = useState(initial.products.some((p) => p.catalog) ? "Catálogo" : "Simulação");
  const [research, setResearch] = useState(false);
  const researching = ml && hasCatalog && research;
  const applyCapture = useCallback((id: number, name: string, cards: unknown, at: string) => {
    setData((d) => ({
      ...d,
      products: d.products.map((p) =>
        p.id === id && p.scenario.name.trim() === name && p.catalog ? mergeCapture(p, cards, at) : p
      )
    }));
  }, []);
  const [showCatalog, setShowCatalog] = useState(false);
  const [showMarket, setShowMarket] = useState(false);

  function simulate(id: number) {
    setActive(id);
    setSection("Simulação");
    setShowMarket(false);
    setShowCompetitors(false);
  }
  const [allChannels, setAllChannels] = useState(false);
  const comparing = section === "Comparar canais";
  const comparingAll = comparing && products.length > 1 && allChannels;
  const presumed = fiscal.mode === "presumido";
  const pairs = products.map((p) =>
    (ml || comparingAll || (comparing && p.id === active)) && quotesById[p.id]?.key === quoteKey(p)
      ? quotesById[p.id]
      : undefined
  );
  const rows = products.map((p, i) =>
    analyze(p, fiscal, pairs[i]?.main, pairs[i]?.alternate, market, data.amazon)
  );
  const lines = products.map((p, i) => ({ p, a: rows[i], pair: ml ? pairs[i] : undefined }));
  const index = products.indexOf(current);
  const analysis = rows[index];
  const quotes = pairs[index]?.main ?? waiting(current);
  const alternate = pairs[index]?.alternate;
  const { scenario: s, pricing, method, summary, result } = analysis;
  const product = { ...current, scenario: s, offers: analysis.offers };
  const presentedOffers = references(analysis)
    .filter((row) => row.included)
    .map((row) => row.card);
  const channelCatalog = comparingAll
    ? products.map((p, i) => ({
        id: p.id,
        simulated: !!p.catalog?.simulated,
        rows: compareMarkets(data, p, pairs[i]?.main)
      }))
    : [];
  const channelRows = comparingAll
    ? channelCatalog[index].rows
    : comparing
      ? compareMarkets(data, current, pairs[index]?.main)
      : [];
  const canCompare = comparingAll
    ? channelCatalog.some((i) => i.rows.some((row) => !!row.result))
    : channelRows.some((row) => !!row.result);
  function changeChannel(next: Market) {
    setAllChannels(false);
    if (next === market && !comparing) return;
    if (section === "Anúncios e frete" || comparing) setSection("Simulação");
    setShowMarket(false);
    setShowCompetitors(false);
    if (next !== market) setQuotes({});
    edit({ market: next });
  }
  const channels = <MeetingChannels market={market} comparing={comparing} change={changeChannel} />;
  const checked = useCheckedPrices(analysis);
  const title = (p: Product) => p.scenario.name.trim() || "Produto " + p.id;
  const dirty = JSON.stringify(data) !== JSON.stringify(newMeeting());
  const canReplace = () =>
    !dirty || window.confirm("Substituir a reunião atual? Salve a reunião antes se quiser retomá-la.");
  const changeFiscal = (f: Fiscal) =>
    setData((d) => ({
      ...d,
      fiscal: f,
      products:
        d.fiscal.mode === f.mode
          ? d.products
          : d.products.map((p) => ({ ...p, listing: { ...p.listing, icms: "", credit: "" } }))
    }));
  const found = useCallback(
    (company: Company) =>
      setData((d) => ({
        ...d,
        client: d.client || company.name,
        fiscal: d.fiscal.mode ? d.fiscal : { ...emptyFiscal, mode: suggestedMode(company) }
      })),
    []
  );
  function changeCnpj(value: string) {
    if (cleanCnpj(value) === cleanCnpj(cnpj)) {
      edit({ cnpj: value });
      return true;
    }
    if (validCnpj(cleanCnpj(cnpj))) {
      if (
        !window.confirm(
          "Mudar o CNPJ inicia outra reunião e limpa produtos, custos e referências. Continuar?"
        )
      )
        return false;
      replace({ ...newMeeting(), cnpj: value });
      return false;
    }
    edit({
      cnpj: value,
      fiscal: emptyFiscal,
      products: products.map((p) => ({ ...p, listing: { ...p.listing, icms: "", credit: "" } }))
    });
    return true;
  }
  const update = (change: Partial<Product>) =>
    setData((d) => ({ ...d, products: d.products.map((p) => (p.id === active ? { ...p, ...change } : p)) }));
  const costs = ml ? null : market === "amazon" ? (
    <AmazonCosts
      analysis={analysis}
      product={current}
      update={update}
      configure={(amazon) => edit({ amazon })}
    />
  ) : (
    <ChannelCosts market={market} price={s.price} />
  );
  function setField(key: keyof Scenario, value: string) {
    if (key === "name") {
      if (
        current.offers.length &&
        !window.confirm(
          "Mudar o produto remove os preços observados e refaz a busca de categoria. Continuar?"
        )
      )
        return;
      update(changeName(current, value));
      return;
    }
    update({
      scenario: { ...current.scenario, [key]: value },
      ...(key === "price" && current.catalog ? { catalog: { ...current.catalog, simulated: false } } : {})
    });
  }
  const setPrice = (value: string) =>
    update({
      scenario: { ...current.scenario, price: value },
      ...(current.catalog ? { catalog: { ...current.catalog, simulated: true } } : {})
    });
  const price = priceInReais(s.price);
  const balanceFor = (row: MeetingQuote) =>
    price == null ? undefined : compareAt(s, s.price, { ...pricing, quotes: { [price]: row } })?.contribution;
  const marketplace = {
    listing,
    quotes,
    price: s.price,
    balanceFor,
    update: (next: Listing) =>
      update({
        listing: next,
        ...(listing.free !== next.free ? { scenario: { ...current.scenario, freight: "" } } : {})
      })
  };
  const comparison = {
    summary: [summary, analysis.packageNote].filter(Boolean).join(" · "),
    pricing,
    product,
    setPrice,
    message: ml ? quotes.message : "",
    checked
  };
  const matrix = {
    checked,
    analysis,
    select: (price: string, type: string, free: boolean) => {
      if (!dialog.current?.open) setSection("Simulação");
      else {
        setShowMarket(false);
        setShowCompetitors(false);
        dialog.current.scrollTo(0, 0);
      }
      update({
        ...(current.catalog && priceInReais(price) !== priceInReais(current.scenario.price)
          ? { catalog: { ...current.catalog, simulated: false } }
          : {}),
        scenario: { ...current.scenario, price: price.includes(",") ? price : price.replace(".", ",") },
        listing: { ...listing, listingTypeId: type, free }
      });
    },
    quoteMessage: ml && !listing.manual ? quotes.message : undefined,
    retry: quotes.failed ? quotes.retry : alternate?.failed ? alternate.retry : undefined
  };

  function field(key: keyof typeof fields) {
    return (
      <label key={key} className="flex min-w-0 flex-col justify-end text-[13px] font-medium sm:text-sm">
        {key === "price"
          ? "Venda (R$)"
          : key === "cost"
            ? "Custo (R$)"
            : key === "goal"
              ? "Meta (%)"
              : fields[key]}
        <Input
          aria-label={fields[key]}
          className="mt-1.5 h-11 px-2.5 sm:px-3"
          value={s[key]}
          inputMode={key === "name" ? "text" : "decimal"}
          maxLength={key === "name" ? 180 : 24}
          placeholder={key === "name" ? "Marca, modelo e quantidade" : "—"}
          onChange={(e) => setField(key, e.target.value)}
        />
      </label>
    );
  }
  const compareView = comparing && (
    <>
      {products.length > 1 && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => setAllChannels(!comparingAll)}>
            {comparingAll ? "Ver produto em análise" : "Ver todos os produtos (" + products.length + ")"}
          </Button>
        </div>
      )}
      {comparingAll ? (
        <ChannelCatalog
          items={channelCatalog}
          select={(id) => {
            setActive(id);
            setAllChannels(false);
            dialog.current?.scrollTo(0, 0);
          }}
        />
      ) : (
        <MeetingComparison
          rows={channelRows}
          open={changeChannel}
          mlMessage={quotes.message}
          simulated={!!current.catalog?.simulated}
          inputs={
            <>
              {field("price")}
              {field("cost")}
              {field("goal")}
            </>
          }
        />
      )}
    </>
  );
  const switchProduct = (id: number) => (comparing ? setActive(id) : simulate(id));
  const tabs = products.map((p) => (
    <Button
      key={p.id}
      className="max-w-52"
      aria-pressed={p.id === active}
      variant={p.id === active ? "secondary" : "ghost"}
      onClick={() => switchProduct(p.id)}
    >
      <span className="truncate">{title(p)}</span>
    </Button>
  ));
  function save() {
    try {
      const draft = readMeeting(JSON.stringify(data));
      download(new Blob([JSON.stringify(draft)], { type: "application/json" }), "reuniao-truth.json");
      setNotice("Arquivo salvo com os dados comerciais. Guarde em local seguro e use Abrir para retomar.");
    } catch {
      setNotice("Confira os campos e o limite de 100 referências por produto antes de salvar.");
    }
  }
  async function open(file: File) {
    try {
      if (file.size > 5_000_000) throw new Error();
      let warning = "";
      const draft = readMeeting(await file.text(), () => {
        warning =
          "Fretes adicionais da Shopee ou do TikTok no arquivo antigo foram desconsiderados. Confira as margens.";
      });
      if (canReplace()) replace(draft, warning);
    } catch {
      setNotice("Arquivo inválido. Escolha um arquivo JSON salvo pelo simulador.");
    }
  }
  async function pdf() {
    if (!comparing && rows.some((a) => !a.result || benchmark(a).selected.some((o) => !o.result))) {
      setNotice("Complete os produtos e aguarde as cotações dos preços observados para gerar o PDF.");
      return;
    }
    if (
      !comparing &&
      ml &&
      rows.some((a) => !a.listing.manual && a.variants(a.scenario.price).some((v) => !v.blocked && !v.result))
    ) {
      setNotice("Aguarde as cotações dos dois anúncios ou tente recotar a modalidade pendente.");
      return;
    }
    setExporting(true);
    try {
      const { createReport } = await import("@/lib/meeting-report");
      const bytes = await createReport(
        data,
        rows,
        comparing
          ? { channels: channelRows, product: current, catalog: comparingAll ? channelCatalog : undefined }
          : undefined
      );
      download(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "diagnostico-truth.pdf");
      setNotice("PDF gerado com os custos e as margens desta reunião.");
    } catch {
      setNotice("Falha ao gerar o PDF. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="mx-auto max-w-6xl space-y-4 py-4 text-ink">
      {(ml || comparingAll ? products : comparing ? [current] : []).map((p) => (
        <ProductQuotes key={p.id} product={p} report={report} />
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Kicker>Pré-venda</Kicker>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Simulador de margem</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            hidden
            type="file"
            accept=".json"
            ref={input}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void open(f);
            }}
          />
          {!companyPage && (
            <Button variant="ghost" className="px-3" onClick={() => setCompanyPage(true)}>
              <Building2 size={16} />
              Empresa
            </Button>
          )}
          {owner && (
            <MeetingHistory
              owner={owner}
              data={data}
              resume={(meeting) => {
                if (!canReplace()) return false;
                replace(meeting, "Reunião retomada. Confira a data da pesquisa de concorrentes.");
                return true;
              }}
            />
          )}
          <CatalogImport
            market={market}
            room={100 - products.length + (empty ? 1 : 0)}
            add={(rows, type, free, goal) => {
              const items = rows.map((row) =>
                catalogProduct(row, nextId.current++, type, free, goal, newRate)
              );
              edit({ products: [...(empty ? [] : products), ...items] });
              setActive(items[0].id);
              setNotice("");
              setSection("Catálogo");
              setCompanyPage(false);
            }}
          />
          <details
            className="relative"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.open = false;
                e.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary className="focus-ring flex h-10 cursor-pointer list-none items-center gap-2 rounded-full px-3 text-sm font-medium hover:bg-panel-inset">
              Arquivo <ChevronDown size={15} />
            </summary>
            <div
              className="absolute left-1/2 z-20 mt-2 grid w-48 -translate-x-1/2 rounded-control border border-line bg-panel p-1 shadow-lift"
              onClick={(e) => {
                if ((e.target as Element).closest("button"))
                  (e.currentTarget.parentElement as HTMLDetailsElement).open = false;
              }}
            >
              <Button
                className="justify-start rounded-lg px-3 text-ink"
                variant="ghost"
                onClick={() => input.current?.click()}
              >
                <FolderOpen size={16} />
                Abrir reunião
              </Button>
              <Button className="justify-start rounded-lg px-3 text-ink" variant="ghost" onClick={save}>
                <Save size={16} />
                Salvar reunião
              </Button>
              <Button className="justify-start rounded-lg px-3 text-ink" variant="ghost"
                onClick={() => {
                  const csv = salesPlan(data,products.map((_,i)=>pairs[i]?.main));
                  download(new Blob([csv],{type:"text/csv;charset=utf-8"}),"plano-comercial.csv");
                  setNotice("Plano exportado com as margens e pendências por produto e canal.");
                }}>
                <FileDown size={16} /> Plano comercial CSV
              </Button>
              <Button
                className="justify-start rounded-lg px-3 text-ink"
                variant="ghost"
                disabled={exporting || (comparing ? !canCompare : !result)}
                onClick={pdf}
              >
                <FileDown size={16} />
                {exporting ? "Gerando…" : comparing ? "Exportar comparação em PDF" : "Exportar PDF"}
              </Button>
              <Button
                className="justify-start rounded-lg px-3 text-ink"
                variant="ghost"
                onClick={() => {
                  if (canReplace()) replace(newMeeting());
                }}
              >
                <Plus size={16} /> Nova reunião
              </Button>
            </div>
          </details>
          {!companyPage && (
            <Button
              disabled={
                comparing
                  ? !canCompare
                  : section === "Catálogo"
                    ? !researching && !rows.some((a) => a.result)
                    : !result
              }
              onClick={() => {
                setShowCatalog(section === "Catálogo");
                setShowMarket(section === "Anúncios e frete");
                setShowCompetitors(section === "Concorrência");
                dialog.current?.showModal();
                dialog.current?.scrollTo(0, 0);
              }}
            >
              <Presentation size={17} />
              Apresentar
            </Button>
          )}
        </div>
      </div>
      <MeetingExtension />
      {notice && (
        <div
          className="flex items-center justify-between gap-2 rounded-control bg-panel-inset px-4 text-sm"
          role="status"
        >
          {notice}
          <Button variant="ghost" onClick={() => setNotice("")}>
            Fechar
          </Button>
        </div>
      )}
      <div hidden={!companyPage} className="mx-auto max-w-4xl space-y-5 pt-6">
        <p className="text-sm text-muted">
          Preencha uma vez para usar os mesmos impostos em todas as simulações desta reunião.
        </p>
        <MeetingCompany
          fiscal={fiscal}
          change={changeFiscal}
          cnpj={cnpj}
          setCnpj={changeCnpj}
          client={client}
          setClient={(client) => edit({ client })}
          found={found}
          summary={
            s.tax
              ? method +
                " · " +
                s.tax.replace(".", ",") +
                "%" +
                (presumed ? " antes do crédito de ICMS" : fiscal.mode === "manual" ? "" : " estimados")
              : ""
          }
        />
        <div className="flex justify-end">
          <Button onClick={() => setCompanyPage(false)}>
            {fiscal.mode ? "Continuar" : "Preencher depois"} <ArrowRight size={16} />
          </Button>
        </div>
      </div>
      <div hidden={companyPage}>
        <div className="space-y-4">
          <MeetingAdvertising rate={advertising} change={setAdvertising}>
            {channels}
          </MeetingAdvertising>
          {!s.tax && !(presumed && fiscal.confirmed) && (
            <button className="focus-ring text-sm text-warn underline" onClick={() => setCompanyPage(true)}>
              Completar dados da empresa para calcular a margem
            </button>
          )}
          <nav
            className="flex flex-wrap items-center gap-x-5 border-b border-line text-sm"
            aria-label="Análises da reunião"
          >
            {[
              ...(hasCatalog ? ["Catálogo"] : []),
              "Simulação",
              "Comparar canais",
              ...(ml && !listing.manual ? ["Anúncios e frete"] : []),
              "Concorrência"
            ].map((name) => (
              <button
                type="button"
                key={name}
                className="focus-ring min-h-11 border-b-2 border-transparent font-medium text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-ink"
                aria-pressed={section === name}
                onClick={() => setSection(name)}
              >
                {name}
                {name === "Catálogo" && " (" + products.length + ")"}
              </button>
            ))}
            <div className="ml-auto">
              <Button
                variant="ghost"
                disabled={products.length >= 100}
                onClick={() => {
                  const p = newProduct(nextId.current++, newRate);
                  edit({ products: [...products, p] });
                  simulate(p.id);
                }}
              >
                <Plus size={15} />
                Novo produto
              </Button>
            </div>
          </nav>
          {hasCatalog && (
            <div hidden={section !== "Catálogo"}>
              {ml && (
                <CatalogSearch lines={lines} apply={applyCapture} show={research} toggle={setResearch} />
              )}
              {researching && (
                <ResearchResults
                  lines={lines}
                  choose={(id, categoryId) =>
                    setData((d) => ({
                      ...d,
                      products: d.products.map((p) =>
                        p.id === id ? { ...p, listing: { ...p.listing, categoryId } } : p
                      )
                    }))
                  }
                  select={(id) => {
                    setActive(id);
                    setSection("Concorrência");
                  }}
                />
              )}
              <div hidden={researching}>
                <CatalogTable
                  checked={checked}
                  active={active}
                  lines={lines}
                  select={simulate}
                  update={(products) => edit({ products })}
                />
              </div>
            </div>
          )}
          {section !== "Catálogo" && !comparingAll && products.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              {hasCatalog ? (
                <select
                  className="max-w-[65%] truncate rounded-lg border border-line bg-panel px-3 py-2 text-sm"
                  aria-label="Produto em análise"
                  value={active}
                  onChange={(e) => switchProduct(Number(e.target.value))}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {title(p)}
                    </option>
                  ))}
                </select>
              ) : (
                tabs
              )}
              <Button
                className="ml-auto text-xs"
                variant="ghost"
                onClick={() => {
                  if (!window.confirm("Excluir " + title(current) + " e seus preços observados?")) return;
                  const remaining = products.filter((p) => p !== current);
                  edit({ products: remaining });
                  simulate(remaining[0].id);
                }}
              >
                Excluir produto
              </Button>
            </div>
          )}
          <div hidden={section !== "Simulação"}>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.06fr)]">
              <div className="min-w-0 space-y-4">
                <Panel className="min-w-0 space-y-4 p-4 sm:p-5">
                  <h2 className="flex items-center gap-2 font-semibold">
                    <Package size={18} className="text-green-text" />
                    Produto e preço
                  </h2>
                  {current.catalog?.sku && <p className="text-xs text-muted">SKU {current.catalog.sku}</p>}
                  {field("name")}
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {field("price")}
                    {field("cost")}
                    {field("goal")}
                  </div>
                  {presumed && (
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <label>
                        ICMS de saída (%)
                        <Input
                          inputMode="decimal"
                          value={listing.icms}
                          onChange={(e) => update({ listing: { ...listing, icms: e.target.value } })}
                        />
                      </label>
                      <label>
                        Crédito de ICMS (R$)
                        <Input
                          inputMode="decimal"
                          placeholder="0 se não houver"
                          value={listing.credit}
                          onChange={(e) => update({ listing: { ...listing, credit: e.target.value } })}
                        />
                      </label>
                    </div>
                  )}
                  {ml ? <MeetingMarketplace key={active} {...marketplace} /> : costs}
                  {ml && listing.manual && (
                    <div className="grid grid-cols-2 gap-3">
                      {field("commission")}
                      {field("fee")}
                      <div className="col-span-2">{field("freight")}</div>
                    </div>
                  )}
                  <details className="group border-t border-line">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 pt-3 text-sm font-medium">
                      Custos adicionais{" "}
                      <span className="ml-auto text-xs font-normal text-muted">
                        {[s.packing, s.returns, s.extraRate, s.other].every(
                          (v) => v.trim() && Number(v.replace(",", ".")) === 0
                        )
                          ? "Zerados · revisar"
                          : "Revisar valores"}
                      </span>
                      <ChevronDown size={16} className="group-open:rotate-180" />
                    </summary>
                    <div className="mt-3 grid grid-cols-2 items-end gap-3">
                      {field("packing")}
                      {field("returns")}
                      {field("extraRate")}
                      {field("other")}
                    </div>
                    <p className="mt-3 text-xs text-muted">Em devoluções, use a perda média por venda.</p>
                  </details>
                </Panel>
              </div>
              <div className="min-w-0 lg:sticky lg:top-4">
                <Comparison {...comparison} />
              </div>
            </div>
          </div>
          {section !== "Simulação" && section !== "Catálogo" && products.length === 1 && (
            <h2 className="text-lg font-semibold">{title(product)}</h2>
          )}
          {compareView}
          {section === "Anúncios e frete" && <ListingComparison {...matrix} />}
          <div hidden={section !== "Concorrência"}>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
              <ReferenceForm
                key={market + "-" + active + "-" + s.name}
                market={market}
                product={product}
                add={(offer) => update({ offers: [...current.offers, { ...offer, market }] })}
              />
              <div className="min-w-0 lg:sticky lg:top-4">
                <CompetitorPrices
                  {...matrix}
                  setSample={(changes) =>
                    update({
                      offers: current.offers.map((offer) =>
                        changes.has(offer) ? { ...offer, inSample: changes.get(offer) } : offer
                      )
                    })
                  }
                  remove={(offer) => update({ offers: current.offers.filter((o) => o !== offer) })}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      <dialog
        aria-label="Comparação de preços e margem"
        ref={dialog}
        className="m-auto max-h-[96dvh] w-[min(96vw,1100px)] max-w-none space-y-4 overflow-auto rounded-card border border-line bg-bg p-3 text-ink backdrop:bg-[var(--overlay)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 break-words">
            <p className="text-sm text-muted">{client}</p>
            <h2 className="text-lg font-semibold tracking-tight sm:text-2xl">
              {comparingAll
                ? "Comparar canais"
                : showCatalog
                  ? researching
                    ? "Concorrência no Mercado Livre"
                    : "Margem por produto"
                  : title(product)}
            </h2>
          </div>
          {!comparing && channels}
          {!showCatalog && (
            <Button variant="ghost" onClick={() => setSection(comparing ? "Simulação" : "Comparar canais")}>
              {comparing ? "Voltar à simulação" : "Comparar canais"}
            </Button>
          )}
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Voltar à edição
          </Button>
        </div>
        <MeetingAdvertising rate={advertising} change={setAdvertising} />
        {comparing ? (
          <>
            {!comparingAll && products.length > 1 && (
              <Select
                aria-label="Produto na apresentação"
                value={active}
                onChange={(e) => setActive(Number(e.target.value))}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {title(p)}
                  </option>
                ))}
              </Select>
            )}
            {compareView}
          </>
        ) : showCatalog && researching ? (
          <ResearchResults lines={lines} />
        ) : showCatalog ? (
          <CatalogPresentation
            lines={lines}
            select={(id) => {
              setActive(id);
              setShowCatalog(false);
              setShowMarket(false);
              setShowCompetitors(false);
              dialog.current?.scrollTo(0, 0);
            }}
          />
        ) : (
          <>
            {hasCatalog ? (
              <Button variant="ghost" onClick={() => setShowCatalog(true)}>
                ← Voltar ao catálogo
              </Button>
            ) : (
              products.length > 1 && <div className="flex gap-2 overflow-x-auto pb-2">{tabs}</div>
            )}
            <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <div className="min-w-0 space-y-4">
                <Panel className="min-w-0 space-y-4 p-4 sm:p-5">
                  <h3 className="font-semibold">Simular venda</h3>
                  {ml && !listing.manual && (
                    <div className="grid grid-cols-2 gap-1 rounded-control bg-panel-inset p-1">
                      {["gold_special", "gold_pro"].map((type) => (
                        <button
                          key={type}
                          className="focus-ring min-h-10 rounded-lg text-sm font-medium text-muted aria-pressed:bg-panel aria-pressed:text-ink aria-pressed:shadow-soft"
                          aria-pressed={listing.listingTypeId === type}
                          onClick={() => marketplace.update({ ...listing, listingTypeId: type })}
                        >
                          {type === "gold_pro" ? "Premium" : "Clássico"}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {field("price")}
                    {field("cost")}
                    {field("goal")}
                  </div>
                  {ml ? <ShippingChoice {...marketplace} /> : costs}
                  {ml && listing.manual && field("freight")}
                  {ml && !listing.manual && quotes.failed && (
                    <Button variant="secondary" onClick={quotes.retry}>
                      Tentar cotar de novo
                    </Button>
                  )}
                </Panel>
                {ml && !listing.manual && (
                  <Button
                    className="w-full justify-between rounded-control border border-line text-ink"
                    variant="ghost"
                    aria-expanded={showMarket}
                    onClick={() => setShowMarket(!showMarket)}
                  >
                    Anúncios e frete <ChevronDown className={showMarket ? "rotate-180" : ""} size={16} />
                  </Button>
                )}
                {showMarket && <ListingComparison {...matrix} />}
                {presentedOffers.length > 0 && (
                  <>
                    <Button
                      className="w-full justify-between rounded-control border border-line text-ink"
                      variant="ghost"
                      aria-expanded={showCompetitors}
                      onClick={() => setShowCompetitors(!showCompetitors)}
                    >
                      Concorrência <ChevronDown className={showCompetitors ? "rotate-180" : ""} size={16} />
                    </Button>
                    {showCompetitors && (
                      <CompetitorPrices {...matrix} analysis={{ ...analysis, offers: presentedOffers }} />
                    )}
                  </>
                )}
              </div>
              <div className="order-first min-w-0 md:order-last">
                <Comparison {...comparison} />
              </div>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
