"use client";

import { useEffect, useRef, useState } from "react";
import { Search, Square } from "lucide-react";
import { groups, marketOutcome } from "@/lib/meeting-research";
import type { Analysis, Product } from "@/lib/meeting-project";
import { mlSearch } from "@/lib/sales-meeting";
import { money } from "@/lib/utils";
import { percent } from "./MeetingImpact";
import { Button, Select } from "./ui";
import type { Pair } from "./MeetingQuotes";
import { Panel } from "./hud";

type Line = {
  p: Product;
  a: Analysis;
  pair?: Pair;
};
type Batch = { id: string; jobs: { id: number; name: string; url: string }[]; next: number };
type Apply = (id: number, name: string, cards: unknown, at: string) => void;

export function CatalogSearch({
  lines,
  apply,
  show,
  toggle
}: {
  lines: Line[];
  apply: Apply;
  show: boolean;
  toggle: (value: boolean) => void;
}) {
  const [ready, setReady] = useState(false);
  const running = useRef<Batch | null>(null);
  const [progress, setProgress] = useState("");
  const [failed, setFailed] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const detect = () => setReady(Boolean(document.documentElement.dataset.truthVendas));
    detect();
    const observer = new MutationObserver(detect);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-truth-vendas"] });
    return () => observer.disconnect();
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function stop() {
    clearTimeout(timer.current);
    if (running.current)
      window.postMessage({ type: "truth-vendas-lote-stop", requestId: running.current.id }, location.origin);
    const run = running.current;
    if (run) setFailed((prev) => [...prev, ...run.jobs.slice(run.next).map((j) => j.id)]);
    running.current = null;
    setBusy(false);
    setProgress("Pesquisa interrompida. Os resultados recebidos foram mantidos.");
  }
  useEffect(() => {
    function receive(event: MessageEvent) {
      const run = running.current;
      const msg = event.data;
      if (!run || event.source !== window || event.origin !== location.origin || msg?.requestId !== run.id)
        return;
      if (msg.type === "truth-vendas-lote-end") {
        setProgress(
          msg.blocked
            ? "O Mercado Livre limitou a busca. Confira o acesso antes de retomar."
            : run.next === run.jobs.length
              ? "Coleta concluída. As margens são atualizadas conforme as cotações chegam."
              : "Pesquisa interrompida. Confira o acesso ao Mercado Livre e retome os itens pendentes."
        );
        setFailed((prev) => [...prev, ...run.jobs.slice(run.next).map((j) => j.id)]);
        running.current = null;
        setBusy(false);
        clearTimeout(timer.current);
        return;
      }
      if (msg.type !== "truth-vendas-lote-result" || msg.index !== run.next || !run.jobs[run.next]) return;
      const job = run.jobs[run.next++];
      if (msg.ok && Array.isArray(msg.cards) && msg.cards.length)
        apply(job.id, job.name, msg.cards, new Date().toISOString());
      else setFailed((prev) => [...prev, job.id]);
      setProgress(
        run.next + " de " + run.jobs.length + " buscas · " + (run.jobs[run.next]?.name || "Finalizando…")
      );
      clearTimeout(timer.current);
      timer.current = setTimeout(stop, 60000);
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      clearTimeout(timer.current);

      if (running.current)
        window.postMessage({ type: "truth-vendas-lote-stop", requestId: running.current.id }, location.origin);
      running.current = null;
    };
  }, [apply]);

  function start(retry: boolean) {
    const jobs = lines
      .filter(({ p }) => p.catalog && (!retry || failed.includes(p.id)))
      .map(({ p }) => ({
        id: p.id,
        name: p.scenario.name.trim(),
        url: mlSearch(p.scenario.name)
      }))
      .filter((j) => j.name.length >= 3 && j.url);
    if (!jobs.length) {
      setProgress("Confira os nomes do catálogo.");
      return;
    }
    const id = crypto.randomUUID();
    timer.current = setTimeout(stop, 60000);
    running.current = { id, jobs, next: 0 };
    setFailed([]);
    setBusy(true);
    toggle(true);
    setProgress("0 de " + jobs.length + " buscas · " + jobs[0].name);
    window.postMessage(
      { type: "truth-vendas-lote-search", requestId: id, urls: jobs.map((j) => j.url) },
      location.origin
    );
  }
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="flex rounded-control bg-panel p-1">
        {["Preços do catálogo", "Concorrência no ML"].map((label, i) => (
          <button
            key={label}
            aria-pressed={show === !!i}
            onClick={() => toggle(!!i)}
            className="focus-ring rounded-lg px-3 py-2 text-muted aria-pressed:bg-panel-inset aria-pressed:text-ink"
          >
            {label}
          </button>
        ))}
      </div>
      {busy ? (
        <Button variant="secondary" onClick={stop}>
          <Square size={14} />
          Parar pesquisa
        </Button>
      ) : ready ? (
        <div className="flex flex-wrap gap-2">
          {!!failed.length && (
            <Button variant="secondary" onClick={() => start(true)}>
              Retomar pendentes ({failed.length})
            </Button>
          )}
          <Button onClick={() => start(false)}>
            <Search size={16} />
            Pesquisar concorrentes
          </Button>
        </div>
      ) : (
        <a className="text-xs underline" href="#extensao-vendas" onClick={() => document.getElementById("extensao-vendas")?.setAttribute("open", "")}>
          Instalar a Truth Vendas para pesquisar em lote
        </a>
      )}
      {progress && (
        <p className="w-full text-xs text-muted" role="status">
          {progress} {!!failed.length && "Há buscas pendentes. Resultados anteriores foram preservados."}
        </p>
      )}
    </div>
  );
}

export function ResearchResults({
  lines,
  select,
  choose
}: {
  lines: Line[];
  select?: (id: number) => void;
  choose?: (id: number, categoryId: string) => void;
}) {
  const [filter, setFilter] = useState<keyof typeof groups | null>(null);
  const results = lines
    .filter((l) => l.p.catalog)
    .map((l) => ({ ...l, ...marketOutcome(l.a) }))
    .sort((x, y) => (y.result?.margin ?? -Infinity) - (x.result?.margin ?? -Infinity));
  const visible = results.filter((r) => !filter || r.group === filter);
  return (
    <Panel className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Margem ao igualar a média do Mercado Livre</h2>
        {select && results.some((l) => l.pair?.main.failed) && (
          <Button
            variant="ghost"
            onClick={() =>
              results.forEach((l) => {
                if (l.pair?.main.failed) l.pair.main.retry();
              })
            }
          >
            Recotar pendências
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(groups) as (keyof typeof groups)[]).map((k) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => setFilter(filter === k ? null : k)}
            className="focus-ring rounded-control border border-transparent bg-panel-inset p-3 text-left aria-pressed:border-muted"
          >
            <strong className={"block text-2xl " + groups[k].color}>
              {results.filter((r) => r.group === k).length}
            </strong>
            <span className="text-sm">{groups[k].label}</span>
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        Estimativa com pelo menos 2 anúncios de título semelhante por item. A busca traz até 6 por produto.
        Confira modelo e quantidade antes de apresentar. Os preços do catálogo permanecem iguais.
      </p>
      {filter && (
        <button className="text-sm underline" onClick={() => setFilter(null)}>
          Mostrar todos ({results.length})
        </button>
      )}
      <div className="max-h-[55vh] overflow-auto">
        <table className="w-full min-w-[620px] text-right text-sm tabular-nums">
          <thead className="sticky top-0 bg-panel-inset text-xs text-muted">
            <tr>
              {["Produto", "Similares", "Média", "Sobra", "Margem", "Meta"].map((label) => (
                <th className="p-3 first:text-left" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ p, a, count, mean, result, group, pair }) => {
              const note =
                count < 2
                  ? p.researchedAt || count
                    ? "Poucos similares"
                    : "Sem pesquisa"
                  : !a.scenario.tax
                    ? "Confira o imposto"
                    : !result
                      ? pair?.main.message || "Confira a cotação e os custos"
                      : groups[group].label;
              return (
                <tr key={p.id} className="border-b border-line">
                  <td className="max-w-[300px] p-3 text-left">
                    {select ? (
                      <button
                        className="focus-ring text-left font-medium underline-offset-4 hover:underline"
                        onClick={() => select(p.id)}
                      >
                        {a.name}
                      </button>
                    ) : (
                      a.name
                    )}
                    <span className={"block text-xs " + groups[group].color}>{note}</span>
                    {choose && !p.listing.manual && pair?.main.items && pair.main.items.length > 1 && (
                      <Select
                        aria-label={"Categoria na pesquisa de " + a.name}
                        className={
                          "mt-1 block h-8 max-w-[230px] truncate px-2 text-xs " +
                          (a.category ? "text-muted" : "border-warn text-warn")
                        }
                        value={a.category?.categoryId || ""}
                        onChange={(e) => choose(p.id, e.target.value)}
                      >
                        <option value="" disabled>
                          Escolha a categoria
                        </option>
                        {pair.main.items.map((c) => (
                          <option key={c.categoryId} value={c.categoryId}>
                            {[
                              c.categoryName,
                              ...c.categoryPath.slice(0, -1).map((n) => n.name),
                              c.categoryId
                            ].join(" · ")}
                          </option>
                        ))}
                      </Select>
                    )}
                    {p.researchedAt && (
                      <span className="text-xs text-muted">
                        Busca em{" "}
                        {new Date(p.researchedAt).toLocaleString("pt-BR", {
                          dateStyle: "short",
                          timeStyle: "short"
                        })}
                      </span>
                    )}
                  </td>
                  <td className="p-3">{count}</td>
                  <td className="p-3">{mean != null ? money(mean) : "—"}</td>
                  <td className="p-3">{result ? money(result.contribution) : "—"}</td>
                  <td className={"p-3 font-semibold " + groups[group].color}>
                    {result ? percent(result.margin) : "—"}
                  </td>
                  <td className="p-3">{p.scenario.goal}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && <p className="p-3 text-sm text-muted">Nenhum produto neste grupo.</p>}
      </div>
    </Panel>
  );
}
