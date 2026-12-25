"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X, ZoomIn } from "lucide-react";

import { Platform, TruthLogo } from "./Brand";
import { ProductNotes, ReviewBar, useReview } from "./Review";
import type { ReviewView } from "@/lib/review";
import { markets, type Price } from "@/lib/portal-pricing";
import { Summary, PriceTable, PriceDetails } from "./Prices";

type Item = { id: string; prices: Price[]; sku: string | null; title: string; photos: string[]; description: string };

function extractSpecs(text: string) {
  const match = /(?:^|\n)\s*Ficha T[eé]cnica\s*:?\s*\n/i.exec(text);
  if (!match) return [];
  const lines = text.slice(match.index + match[0].length).split("\n");
  const specs: string[][] = [];
  for (const line of lines) {
    const field = /^([^:]{1,50}):\s*(.+)$/.exec(line.trim());
    if (!field || /^(conteúdo da embalagem|modo de uso)/i.test(field[1])) break;
    specs.push([field[1], field[2]]);
  }
  return specs;
}

function Photo({ url, title, primary = false }: { url?: string; title: string; primary?: boolean }) {
  const [failed, setFailed] = useState("");
  return url && failed !== url
    ? <img key={url} src={url} alt={title} loading={primary ? "eager" : "lazy"}
        fetchPriority={primary ? "high" : "auto"} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(url)}
        className="h-full w-full rounded-xl bg-white object-contain" />
    : <span className="grid h-full place-items-center rounded-xl bg-[var(--panel-inset)] text-sm text-[var(--muted)]">
        {url ? "Foto indisponível" : "Foto em preparação"}
      </span>;
}

export default function Catalog({ name, viewer, items, review }: { name: string; viewer: boolean; items: Item[]; review?: ReviewView }) {
  const api = useReview(review);
  const [onlyNotes, setOnlyNotes] = useState(false);
  const [market, setMarket] = useState("");
  const [table, setTable] = useState(false);
  const available = Object.keys(markets).filter(m => items.some(p => p.prices.some(row => row.market === m)));
  const priced = available.length > 0;
  const [query, search] = useState("");
  const [index, select] = useState(0);
  const [photo, show] = useState(0);
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const zoom = useRef<HTMLDialogElement>(null);
  const noted = (id: string) => !!api?.review.notes.some(n => n.productId === id);
  const matches = items.filter(p => (!onlyNotes || noted(p.id)) && [p.title, p.sku || ""].some(s => s.toLowerCase().includes(query.trim().toLowerCase())));
  const item = matches[index];
  const specs = extractSpecs(item?.description || "");
  const ahead = matches[index + direction];
  const behind = matches[index - direction];
  useEffect(() => {
    if (!open) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    let stopped = false;
    async function warm(url?: string) {
      if (!url || stopped) return;
      const image = new Image();
      image.referrerPolicy = "no-referrer";
      image.fetchPriority = "low";
      image.src = url;
      await image.decode().catch(() => undefined);
    }
    void warm(ahead?.photos[0]);
    void warm(behind?.photos[0]);
    // Evita disputar banda com a capa quando o usuário passa rápido pelos produtos.
    const timer = setTimeout(async () => {
      const photos = (ahead ?? behind)?.photos.slice(1, 6) ?? [];
      for (let i = 0; !stopped && i < photos.length; i += 2) {
        await Promise.all(photos.slice(i, i + 2).map(warm));
      }
    }, 350);
    return () => { stopped = true; clearTimeout(timer); };
  }, [open, ahead, behind]);

  function go(i: number) {
    setDirection(open && i < index ? -1 : 1);
    setOpen(true);
    select(i);
    show(0);
    dialog.current?.scrollTo(0, 0);
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  return <main className="mx-auto max-w-7xl px-5 pb-16 text-[var(--ink)]">
    <header className="flex items-center justify-between border-b border-[var(--line)] py-5">
      <TruthLogo/>
      {viewer ? <button onClick={async () => {
        await fetch(location.pathname + "/sessao", { method: "DELETE" });
        location.reload();
      }}>Sair</button> : <a href="/projects">Voltar aos projetos</a>}
    </header>
    <section className="my-9 flex flex-wrap items-end justify-between gap-5">
      <div><p className="text-xs uppercase tracking-widest text-[var(--accent)]">{api ? "Revisão do cadastro" : "Prévia de anúncios · Somente leitura"}</p>
        <h1 className="mt-2 text-4xl" style={{ fontFamily: "var(--font-serif)" }}>{name}</h1></div>
      <label className="flex w-full items-center gap-3 rounded-full border border-[var(--line-neutral)] px-5 py-3 focus-within:border-[var(--accent)] sm:w-80">
        <Search size={18}/><input type="search" aria-label="Buscar por título ou SKU" placeholder="Buscar por título ou SKU"
          className="min-w-0 flex-1 bg-transparent outline-none" value={query} onChange={e => { select(0); show(0); search(e.target.value); }}/>
      </label>
    </section>
    {api && <ReviewBar api={api} onlyNotes={onlyNotes} setOnlyNotes={v => { select(0); show(0); setOnlyNotes(v); }}/>}
    {priced && <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex rounded-full border border-[var(--line)] p-1">
        {["Vitrine", "Precificação"].map((label,i) => <button key={label} aria-pressed={table === !!i}
          onClick={() => setTable(!!i)} className="rounded-full px-5 py-2 text-sm aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--accent-ink)]">{label}</button>)}
      </div>
      <div role="group" aria-label="Plataforma" className="flex max-w-full flex-wrap items-center gap-2">
        {["", ...available].map(m => <button key={m} type="button" aria-pressed={market === m}
          onClick={() => setMarket(m)}
          className="focus-ring inline-flex h-11 items-center rounded-full border border-[var(--line-neutral)] px-3 text-sm transition hover:border-[var(--accent)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[rgb(var(--accent-rgb)/0.09)]">
          {m ? <Platform market={m}/> : "Todas"}
        </button>)}
      </div>
    </div>}
    <p className="mb-4 text-sm text-[var(--muted)]">{matches.length || "Nenhum"} {matches.length > 1 ? "produtos" : "produto"}</p>
    {table && priced ? <PriceTable items={matches} market={market} go={go}/> :
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
      {matches.map((p,i) => <button key={i} onClick={() => go(i)}
        className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-2 text-left transition hover:border-[var(--accent)]">
        <div className="aspect-square"><Photo url={p.photos[0]} title={p.title}/></div>
        <div className="p-2 sm:p-4">
          <p className="truncate text-xs text-[var(--muted)]">{p.sku ? "SKU " + p.sku : "Sem SKU"}</p>
          {noted(p.id) && <p className="mt-1 text-xs font-semibold" style={{ color: api!.review.notes.some(n => n.productId === p.id && !n.resolved) ? "var(--warn)" : "var(--ok)" }}>
            {api!.review.notes.some(n => n.productId === p.id && !n.resolved) ? "Ajuste pedido" : "Ajuste corrigido"}</p>}
          <p className="mt-2 line-clamp-3 min-h-[4.5em] break-words text-sm sm:text-base">{p.title}</p>
          {priced && <Summary row={p.prices.find(row => !market || row.market === market)}/>}
        </div>
      </button>)}
    </div>}
    <dialog ref={dialog} onClose={() => setOpen(false)} aria-label="Prévia do anúncio" className="m-auto max-h-[92dvh] w-[96vw] max-w-6xl rounded-2xl bg-[var(--panel)] text-inherit backdrop:bg-black/75">
      <div className="sticky top-0 z-10 flex items-center gap-4 border-b border-[var(--line)] bg-[var(--panel)] p-4">
        <button aria-label="Produto anterior" disabled={!index} className="disabled:opacity-30" onClick={() => go(index-1)}><ChevronLeft/></button>
        {index+1} de {matches.length}
        <button aria-label="Próximo produto" disabled={index+1 >= matches.length} className="disabled:opacity-30" onClick={() => go(index+1)}><ChevronRight/></button>
        <button aria-label="Fechar" className="ml-auto" onClick={() => dialog.current?.close()}><X/></button>
      </div>
      {open && item && <article className="grid grid-cols-1 gap-6 p-4 md:grid-cols-[54%_minmax(0,1fr)] md:gap-8 md:p-8">
        <div className="grid min-w-0 grid-cols-1 gap-3 self-start md:grid-cols-[72px_minmax(0,1fr)]">
          <div className="order-last flex min-w-0 gap-2 overflow-auto pb-1 md:order-first md:max-h-[58vh] md:flex-col">
            {item.photos.map((url,i) => <button key={i} aria-label={`Foto ${i+1}`} aria-pressed={photo===i} onClick={() => show(i)}
              className="h-16 w-16 shrink-0 rounded-xl border-2 border-transparent aria-pressed:border-[var(--accent)]">
              <Photo url={url} title={item.title}/></button>)}
          </div>
          <button aria-label="Ampliar foto" disabled={!item.photos.length} onClick={() => zoom.current?.showModal()}
            className="relative block aspect-square w-full min-w-0 self-start overflow-hidden rounded-xl cursor-zoom-in">
            <Photo primary url={item.photos[photo]} title={item.title}/>
            {!!item.photos.length && <ZoomIn className="absolute bottom-3 right-3 h-9 w-9 rounded-full bg-white/90 p-2 text-black shadow"/>}
          </button>
        </div>
        <div className="min-w-0 break-words">
          {item.sku && <p className="text-sm text-[var(--accent)]">SKU {item.sku}</p>}
          <h2 className="mt-2 text-xl font-semibold leading-snug tracking-tight lg:text-2xl">{item.title}</h2>
          {priced && <PriceDetails key={index} rows={item.prices.filter(row => !market || row.market === market)}/>}
          {specs.length > 0 && <>
            <h3 className="mb-3 mt-6 font-semibold">Ficha técnica</h3>
            <dl className="overflow-hidden rounded-xl border border-[var(--line)] text-sm">
              {specs.map(([label, value], i) => <div key={i} className="grid grid-cols-2 gap-3 px-4 py-2.5 odd:bg-[var(--panel-inset)]">
                <dt className="text-[var(--muted)]">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>)}
            </dl>
          </>}
        </div>
        <section className="col-span-full border-t border-[var(--line)] pt-6">
          <h3 className="mb-3 text-xl font-semibold">Descrição do produto</h3>
          <p className="max-w-[88ch] whitespace-pre-line break-words leading-7">{item.description || "Descrição em preparação"}</p>
        </section>
        {api && <ProductNotes key={item.id} api={api} productId={item.id} photo={photo} photoUrl={item.photos[photo]}/>}
      </article>}
    </dialog>
    <dialog ref={zoom} aria-label="Foto ampliada" className="m-auto h-[95dvh] w-[95vw] rounded-xl backdrop:bg-black/90">
      <button className="h-full w-full cursor-zoom-out" aria-label="Fechar ampliação" onClick={() => zoom.current?.close()}>
        {item && <Photo url={item.photos[photo]} title={item.title}/>}
        <X className="absolute right-4 top-4 rounded-full bg-white text-black"/>
      </button>
    </dialog>
  </main>;
}
