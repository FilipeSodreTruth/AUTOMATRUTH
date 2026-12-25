"use client";

import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { rankOffers } from "@/lib/meeting-offers";
import type { Offer } from "@/lib/sales-meeting";
import { money } from "@/lib/utils";
import { Button } from "./ui";

export function OfferPhoto({ offer, small = false }: { offer: Offer; small?: boolean }) {
  const [failed, setFailed] = useState("");
  const src = offer.thumbnail;
  const style =
    "flex shrink-0 items-center justify-center overflow-hidden border border-line " +
    (small ? "size-9 rounded-lg" : "size-16 rounded-xl");
  if (!src || failed === src)
    return (
      <span
        className={style + " bg-panel-inset text-muted"}
        title="Sem foto disponível"
        aria-label="Sem foto disponível"
      >
        <ImageOff size={18} />
      </span>
    );
  return (
    <a
      className={style + " focus-ring cursor-zoom-in bg-[var(--meeting-photo)]"}
      href={src}
      target="_blank"
      rel="noreferrer"
      aria-label={"Ampliar foto de " + offer.title}
    >
      <img
        width="64"
        height="64"
        className="h-full w-full object-contain"
        src={src}
        alt={offer.title}
        referrerPolicy="no-referrer"
        onError={() => setFailed(src)}
      />
    </a>
  );
}

const pageSize = 6;
export function MeetingOffers({
  name,
  cards,
  offers,
  add
}: {
  name: string;
  cards: Offer[];
  offers: Offer[];
  add: (card: Offer) => void;
}) {
  const ranked = useMemo(() => rankOffers(name, cards), [name, cards]);
  const groups = {
    Todos: ranked,
    "Mais parecidos": ranked.filter((row) => row.similar),
    Kits: ranked.filter((row) => row.kit)
  };
  const [group, setGroup] = useState<keyof typeof groups>("Todos");
  const [page, setPage] = useState(0);
  const results = groups[group];
  const start = page * pageSize;
  const end = Math.min(start + pageSize, results.length);
  const pages = Math.ceil(results.length / pageSize);
  return (
    <section aria-label="Anúncios do Mercado Livre" className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">
          {cards.length} {cards.length === 1 ? "anúncio importado" : "anúncios importados"}
        </h3>
        <div className="flex items-center gap-2 tabular-nums">
          <span aria-live="polite">
            {results.length === 1 ? "1 resultado" : `${start + 1}–${end} de ${results.length}`}
          </span>
          {pages > 1 && (
            <>
              <button
                type="button"
                aria-label="Página anterior"
                className="focus-ring rounded-lg border border-line p-1.5 text-ink hover:bg-panel-inset disabled:opacity-30"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Próxima página"
                className="focus-ring rounded-lg border border-line p-1.5 text-ink hover:bg-panel-inset disabled:opacity-30"
                disabled={page + 1 === pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(groups) as (keyof typeof groups)[]).map(
          (key) =>
            groups[key].length > 0 && (
              <button
                key={key}
                type="button"
                aria-label={key}
                aria-pressed={group === key}
                onClick={() => {
                  setGroup(key);
                  setPage(0);
                }}
                className={
                  "focus-ring rounded-full border px-3 py-1.5 font-medium " +
                  (group === key
                    ? "border-accent bg-[rgb(var(--accent-rgb)/.08)] text-green-text"
                    : "border-line hover:text-ink")
                }
              >
                {key} <span className="ml-1 tabular-nums">{groups[key].length}</span>
              </button>
            )
        )}
      </div>
      <p className="leading-relaxed">
        {groups["Mais parecidos"].length
          ? "Ordenados por semelhança do título."
          : "Nenhum título indica semelhança suficiente. Confira os anúncios abaixo."}{" "}
        Clique na foto para ampliar.
      </p>
      <ul data-lightbox-group className="divide-y divide-line border-y border-line">
        {results.slice(start, end).map(({ card, similar, label, reason }) => {
          const selected = offers.some((offer) => offer.url === card.url);
          return (
            <li key={card.url} className="flex items-center gap-3 py-3">
              <OfferPhoto offer={card} />
              <div className="min-w-0 flex-1" data-lightbox-ignore>
                <a
                  href={card.url}
                  target="_blank"
                  rel="noreferrer"
                  className="break-words text-[13px] font-medium leading-5 text-ink hover:underline"
                >
                  {card.title}
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong className="text-sm tabular-nums text-ink">{money(Number(card.price))}</strong>
                  <span className={similar ? "text-green-text" : reason ? "text-warn" : "text-muted"}>
                    {label}
                  </span>
                </div>
              </div>
              {selected ? (
                <span className="inline-flex items-center gap-1 font-medium text-green-text">
                  <Check size={14} /> Incluído
                </span>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 shrink-0 border border-line px-3 text-xs text-ink"
                  onClick={() => add(card)}
                >
                  Incluir
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <nav
          className="flex flex-wrap items-center justify-center gap-1 pt-1"
          aria-label="Páginas de anúncios"
        >
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              className={
                "focus-ring size-8 rounded-lg font-medium " +
                (i === page ? "bg-panel-inset text-green-text" : "hover:text-ink")
              }
              aria-current={i === page ? "page" : undefined}
              aria-label={"Página " + (i + 1)}
              onClick={(e) => {
                setPage(i);
                e.currentTarget.closest("section")?.scrollIntoView({ block: "nearest" });
              }}
            >
              {i + 1}
            </button>
          ))}
        </nav>
      )}
    </section>
  );
}
