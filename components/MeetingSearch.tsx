"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { Button } from "@/components/ui";
import { mlSearch, readOffers, type Offer } from "@/lib/sales-meeting";
import { MeetingOffers } from "./MeetingOffers";

export function MeetingSearch({
  name,
  offers,
  add
}: {
  name: string;
  offers: Offer[];
  add: (offer: Offer) => void;
}) {
  const url = mlSearch(name);
  const [flow, setFlow] = useState("");
  const [message, setMessage] = useState("");
  const [cards, setCards] = useState<Offer[]>([]);
  const [extension, setExtension] = useState<"absent" | "old" | "ready">("absent");
  useEffect(() => {
    const root = document.documentElement;
    const detect = () =>
      setExtension(
        root.dataset.truthVendas ? "ready" : root.dataset.truthCapture ? "old" : "absent"
      );
    const observer = new MutationObserver(detect);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-truth-capture", "data-truth-vendas"]
    });
    detect();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!flow) return;
    function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.source !== window ||
        event.origin !== location.origin ||
        data?.type !== "truth-vendas-result" ||
        data.requestId !== flow
      )
        return;
      const found = data.ok ? readOffers(data.cards) : [];
      setCards(found);
      setMessage(
        found.length ? "" : data.error || "Nenhum preço reconhecido. Confira a busca ou informe o preço."
      );
      setFlow("");
    }
    window.addEventListener("message", receive);
    const timeout = setTimeout(() => {
      setMessage("A extensão não respondeu. Recarregue a extensão e a página ou informe o preço.");
      setFlow("");
    }, 50000);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
    };
  }, [flow]);

  function capture() {
    const requestId = crypto.randomUUID();
    setCards([]);
    setMessage(
      "Lendo os anúncios do Mercado Livre… Você voltará à comparação assim que os preços carregarem."
    );
    setFlow(requestId);
    window.postMessage({ type: "truth-vendas-search", searchUrl: url, requestId }, location.origin);
  }

  return (
    <div className="space-y-2 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-3">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-ink underline"
          >
            Buscar no Mercado Livre <ExternalLink size={13} />
          </a>
        ) : (
          <span>Informe o nome ou código do produto para buscar no Mercado Livre.</span>
        )}
        {extension === "ready" ? (
          <Button
            type="button"
            variant="secondary"
            className="h-8 text-xs"
            disabled={!url || !!flow}
            onClick={capture}
          >
            <Search size={14} /> Importar anúncios
          </Button>
        ) : (
          <a href="#extensao-vendas" onClick={() => document.getElementById("extensao-vendas")?.setAttribute("open", "")} className="underline">
            {extension === "old"
              ? "Trocar a Truth Capture pela Truth Vendas"
              : "Instalar a Truth Vendas no Chrome"}
          </a>
        )}
      </div>
      <p role="status">{message}</p>
      {flow && (
        <button
          className="underline"
          onClick={() => {
            setFlow("");
            setMessage("");
          }}
        >
          Parar de aguardar
        </button>
      )}
      {cards.length > 0 && <MeetingOffers name={name} cards={cards} offers={offers} add={add} />}
    </div>
  );
}
