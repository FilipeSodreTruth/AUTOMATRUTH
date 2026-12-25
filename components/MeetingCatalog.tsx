"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, X, FileSpreadsheet, ArrowDownUp } from "lucide-react";
import { Button, Input, Select } from "./ui";
import { Panel } from "./hud";
import { catalogTarget, type CatalogRow } from "@/lib/meeting-catalog";
import { type Analysis, type Product, typeName } from "@/lib/meeting-project";
import { markets, type Market } from "@/lib/meeting-market";
import { amazonCategories } from "@/lib/amazon-dba";
import { localMinimum, priceInReais } from "@/lib/sales-meeting";
import { hundredths } from "@/lib/sales-viability";
import { money } from "@/lib/utils";
import { percent } from "./MeetingSimulation";
import { post } from "./MeetingMarketplace";
import type { Pair, useCheckedPrices } from "./MeetingQuotes";

type Draft = CatalogRow & { selected: boolean };
type ImportProps = {
  market?: Market;
  room: number;
  add: (rows: CatalogRow[], listing: string, free: boolean, goal: string) => void;
};
const valid = (row: CatalogRow) =>
  row.name.trim().length >= 3 && !!priceInReais(row.cost) && (!row.price.trim() || !!priceInReais(row.price));

export function CatalogImport({ room, add, market = "mercado_livre" }: ImportProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [file, choose] = useState<File>();
  const [mode, setMode] = useState("auto");
  const [readers, setReaders] = useState<string[]>([]);
  const [error, fail] = useState("");
  const [warnings, warn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft[]>([]);
  const [listing, setListing] = useState("gold_special");
  const [free, setFree] = useState(true);
  const [goal, setGoal] = useState("10");
  useEffect(() => () => request.current?.abort(), []);
  function clear() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setDraft([]);
    setReaders([]);
    warn([]);
    fail("");
  }
  async function read() {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      fail("Escolha um arquivo de até 10 MB.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    fail("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("ai", mode);
      const res = await fetch("/api/pre-venda/catalogo", { method: "POST", body, signal: controller.signal });
      const data = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok || !data?.rows?.length) {
        fail(data?.error || "Falha ao ler o catálogo. Confira a sessão e o arquivo.");
        return;
      }
      setReaders(data.readers ?? []);
      warn(data.warnings);
      setDraft(data.rows.map((row: CatalogRow, i: number) => ({ ...row, selected: i < room })));
    } catch {
      if (!controller.signal.aborted) fail("Falha de conexão. Tente ler o arquivo de novo.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const selected = draft.filter((r) => r.selected);
  const invalid = selected.filter((r) => !valid(r)).length;
  const change = (i: number, patch: Partial<Draft>) =>
    setDraft((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const message =
    selected.length > room
      ? "A reunião comporta mais " + room + " itens. Desmarque alguns produtos."
      : invalid
        ? "Revise nome, custo e venda das linhas destacadas ou desmarque os itens."
        : !(hundredths(goal) >= 0 && hundredths(goal) < 10000)
          ? "Use uma meta entre 0 e 99,99%."
          : "";
  return (
    <>
      <Button variant="secondary" disabled={!room} onClick={() => dialog.current?.showModal()}>
        <Upload size={16} />
        Importar catálogo
      </Button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(94vw,900px)] max-h-[92dvh] overflow-auto rounded-card border border-line bg-panel p-5 text-ink backdrop:bg-[var(--overlay)]"
        onClose={() => {
          clear();
          choose(undefined);
          setMode("auto");
        }}
      >
        <div className="flex justify-between gap-4">
          <div>
            <h2 className="font-serif text-3xl">{draft.length ? "Revisar catálogo" : "Importar catálogo"}</h2>
            <p className="mt-1 text-sm text-muted">
              Até {room} novos produtos nesta reunião. Os itens atuais serão mantidos.
            </p>
          </div>
          <Button variant="ghost" aria-label="Fechar catálogo" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </Button>
        </div>
        {!draft.length ? (
          <div className="mt-5 space-y-4">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line bg-panel-inset px-4 py-8 text-center focus-within:ring-2 focus-within:ring-info">
              <FileSpreadsheet className="text-green-text" size={28} />
              <strong className="max-w-full break-words text-sm">
                {file?.name || "Escolher arquivo do fornecedor"}
              </strong>
              <span className="text-xs text-muted">Excel (.xlsx), CSV, PDF, Word (.docx), JPG ou PNG · até 10 MB</span>
              <input
                className="sr-only"
                type="file"
                accept=".xlsx,.csv,.pdf,.docx,.jpg,.jpeg,.png"
                disabled={busy}
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = "";
                  fail("");
                }}
              />
            </label>
            <p className="text-sm">
              Use as colunas Produto e Custo. No Word, use tabelas ou tabulações. Envie fotos separadamente. SKU e Preço de venda são opcionais. Um preço único sem indicação
              de venda será tratado como custo.
            </p>
            <a
              className="inline-block text-sm text-green-text underline underline-offset-4"
              download="catalogo-exemplo.csv"
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(
                  "\uFEFFSKU;Produto;Custo;Preço de venda\r\n001;Kit de Frascos para Viagem FWB;8,00;30,00\r\n002;Camisa Pijama;16,50;\r\n"
                )
              }
            >
              Baixar CSV de exemplo
            </a>
            <div className="rounded-control bg-panel-inset p-4 text-sm">
              <label className="block font-medium">
                Como ler o catálogo
                <Select
                  className="mt-2"
                  value={mode}
                  disabled={busy}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option value="auto">Automático · recomendado</option>
                  <option value="local">Somente local · sem IA</option>
                  <option value="1">Usar IA em todo o arquivo</option>
                </Select>
              </label>
              <div className="mt-2 space-y-1 text-xs leading-relaxed text-muted" aria-live="polite">
                {mode === "local" ? (
                  <p>
                    O AutomaTruth lê tabelas do Word, planilhas e PDFs com texto sem enviar o arquivo à IA. Fotos e páginas
                    escaneadas precisam de leitura visual.
                  </p>
                ) : (
                  <>
                    {mode === "auto" ? (
                      <p>
                        O AutomaTruth lê as abas organizadas no servidor, sem gastar créditos. Fotos, PDFs e tabelas ou textos sem padrão são enviados à IA.
                      </p>
                    ) : (
                      <p>
                        Envia à IA a foto, páginas do PDF, texto do Word ou células visíveis da planilha, inclusive as que têm
                        cabeçalho reconhecido.
                      </p>
                    )}
                    <p>
                      A leitura com IA pode consumir créditos. O GPT-6 Luna faz a primeira leitura. Se a
                      resposta falhar na validação, o Claude Haiku 5.5 faz uma segunda tentativa.
                    </p>
                    <p>Limite da IA de 10 páginas por PDF e 100 produtos por leitura.</p>
                  </>
                )}
              </div>
            </div>
            <div className="flex justify-end">
              <Button disabled={!file || busy} onClick={read}>
                {busy ? "Lendo catálogo…" : "Ler arquivo"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {readers.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-sm" role="status">
                <strong>
                  {draft.length} {draft.length === 1 ? "produto identificado" : "produtos identificados"}
                </strong>
                {readers.map((reader) => (
                  <span
                    key={reader}
                    className="rounded-full border border-line bg-panel-inset px-3 py-1 text-xs"
                  >
                    {reader}
                  </span>
                ))}
                {readers.length === 1 && readers[0] === "Leitor local" && (
                  <span className="text-xs text-muted">Sem uso de IA</span>
                )}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {market === "mercado_livre" ? (
                <>
                  {" "}
                  <label className="text-sm">
                    Anúncio
                    <Select value={listing} onChange={(e) => setListing(e.target.value)}>
                      <option value="gold_special">Clássico</option>
                      <option value="gold_pro">Premium</option>
                    </Select>
                  </label>
                  <label className="text-sm">
                    Frete
                    <Select value={String(free)} onChange={(e) => setFree(e.target.value === "true")}>
                      <option value="true">Grátis pelo vendedor</option>
                      <option value="false">Padrão, se disponível</option>
                    </Select>
                  </label>
                </>
              ) : (
                <p className="sm:col-span-2 text-sm">{markets[market]} · Tarifas estimadas por item.</p>
              )}
              <label className="text-sm">
                Meta de margem (%)
                <Input value={goal} inputMode="decimal" onChange={(e) => setGoal(e.target.value)} />
              </label>
            </div>
            <p className="text-sm">
              Sem preço de venda, calculamos quanto cobrar para alcançar a meta. Confira o custo por unidade e
              os kits.
            </p>
            {warnings.map((w) => (
              <p className="text-xs text-warn" key={w}>
                {w}
              </p>
            ))}
            <div className="max-h-[40vh] overflow-auto rounded-control border border-line">
              <table className="w-full min-w-[590px] text-left text-sm">
                <thead className="sticky top-0 bg-panel-inset text-xs">
                  <tr>
                    <th className="p-3">
                      <input
                        aria-label="Selecionar até o limite"
                        type="checkbox"
                        checked={selected.length === Math.min(room, draft.length)}
                        onChange={(e) =>
                          setDraft(draft.map((r, i) => ({ ...r, selected: e.target.checked && i < room })))
                        }
                      />
                    </th>
                    <th>Produto e origem</th>
                    <th className="w-32">Custo (R$)</th>
                    <th className="w-32">Venda (R$)</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.map((r, i) => (
                    <tr
                      key={i}
                      className={"border-t border-line " + (r.selected && !valid(r) ? "bg-[var(--meeting-warning)]" : "")}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={"Selecionar linha " + (i + 1)}
                          checked={r.selected}
                          onChange={(e) => change(i, { selected: e.target.checked })}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          aria-label={"Produto " + (i + 1)}
                          maxLength={180}
                          value={r.name}
                          onChange={(e) => change(i, { name: e.target.value })}
                        />
                        <span className="text-xs text-muted">
                          {r.sku && r.sku + " · "}
                          {r.source} · {r.dimensions ? "Medidas da planilha" : "Embalagem estimada"}
                        </span>
                      </td>
                      {(["cost", "price"] as const).map((k) => (
                        <td key={k} className="pr-2 align-top pt-2">
                          <Input
                            maxLength={24}
                            inputMode="decimal"
                            aria-label={(k === "cost" ? "Custo" : "Venda") + " linha " + (i + 1)}
                            value={r[k]}
                            placeholder={k === "cost" ? "Obrigatório" : "Opcional"}
                            onChange={(e) => change(i, { [k]: e.target.value })}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="ghost" onClick={clear}>
                Voltar
              </Button>
              <span className="text-xs text-muted">
                {selected.length} de {draft.length} selecionados
              </span>
              <Button
                disabled={!selected.length || !!message}
                onClick={() => {
                  add(selected, listing, free, goal);
                  dialog.current?.close();
                }}
              >
                Analisar {selected.length} {selected.length === 1 ? "produto" : "produtos"}
              </Button>
            </div>
            {message && (
              <p role="alert" className="text-sm text-warn">
                {message}
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-warn">
            {error}
          </p>
        )}
      </dialog>
    </>
  );
}

type Line = { p: Product; a: Analysis; pair?: Pair };
type Target = { key: string; value: number | null };
const keyFor = ({ a }: Line) =>
  JSON.stringify([
    a.scenario,
    a.listing,
    a.category?.categoryId,
    a.row,
    a.pricing.share,
    a.pricing.quarter,
    a.pricing.credit
  ]);
function TargetQuote({ line, save }: { line: Line; save: (id: number, target: Target) => void }) {
  const { p, a } = line;
  const key = keyFor(line);
  const usable =
    !!a.category &&
    !!a.scenario.tax &&
    !!priceInReais(a.scenario.cost) &&
    !a.listing.manual &&
    (!a.scenario.price.trim() || !!a.result);
  useEffect(() => {
    if (!usable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const l = a.listing;
      const value = await catalogTarget(a, async (price) => {
        if (controller.signal.aborted) return null;
        if (price === a.result?.price && a.row) return a.row;
        const response = await post(
          "/api/pre-venda/cotacao",
          {
            price,
            categoryId: a.category!.categoryId,
            listingTypeId: l.listingTypeId,
            free: l.free,
            weightG: +l.weightG,
            heightCm: +l.heightCm,
            widthCm: +l.widthCm,
            lengthCm: +l.lengthCm
          },
          controller.signal
        ).catch(() => null);
        return response?.quote ?? null;
      });
      if (!controller.signal.aborted) save(p.id, { key, value });
    }, 550);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, usable, p.id, save]);
  return null;
}

type TableProps = {
  checked: ReturnType<typeof useCheckedPrices>;
  lines: Line[];
  active: number;
  select: (id: number) => void;
  update: (products: Product[]) => void;
};
function CatalogSummary({ lines }: { lines: Line[] }) {
  const counts = { met: 0, below: 0, loss: 0, simulated: 0, pending: 0 };
  for (const { p, a } of lines) {
    if (!a.result) counts.pending++;
    else if (p.catalog?.simulated) counts.simulated++;
    else if (a.result.margin < 0) counts.loss++;
    else if (a.result.margin < hundredths(p.scenario.goal) / 100) counts.below++;
    else counts.met++;
  }
  const groups = [
    { title: "na meta ou acima", count: counts.met, color: "bg-accent" },
    { title: "abaixo da meta", count: counts.below, color: "bg-warn" },
    { title: "com déficit", count: counts.loss, color: "bg-danger" },
    { title: "com preço simulado", count: counts.simulated, color: "bg-info" },
    { title: counts.pending === 1 ? "pendente" : "pendentes", count: counts.pending, color: "bg-muted" }
  ].filter((item) => item.count);
  return (
    <div className="space-y-3 pb-2">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {groups.map((group) => (
          <span key={group.title} className={group.color} style={{ flex: group.count }} />
        ))}
      </div>
      <ul
        className="flex flex-wrap gap-x-6 gap-y-2 text-sm"
        aria-label="Produtos por situação"
        aria-live="polite"
      >
        {groups.map((group) => (
          <li key={group.title} className="flex items-center gap-2 text-muted">
            <i className={"h-2 w-2 rounded-full " + group.color} />
            <strong className="text-ink">{group.count}</strong>
            {group.title}
          </li>
        ))}
      </ul>
    </div>
  );
}
function marginColor(line: Line) {
  const result = line.a.result;
  if (!result) return "text-muted";
  if (result.margin < 0) return "text-danger";
  if (line.p.catalog?.simulated) return "text-info";
  return result.margin < hundredths(line.p.scenario.goal) / 100 ? "text-warn" : "text-green-text";
}

export function CatalogPresentation({ lines, select }: Pick<TableProps, "lines" | "select">) {
  const description = ({ p, a }: Line) =>
    a.pricing.local
      ? markets[a.market] + " · Tarifas estimadas"
      : p.listing.manual
        ? "Tarifas manuais"
        : typeName(p.listing.listingTypeId) + " · " + a.shipping;
  const formats = new Set(lines.filter((l) => l.a.result).map(description));
  const common = formats.size === 1 ? [...formats][0] : "";
  return (
    <Panel className="space-y-4 p-4 sm:p-6">
      <CatalogSummary lines={lines} />
      {common && <p className="text-sm text-muted">{common}</p>}
      <div className="max-h-[56dvh] overflow-auto tabular-nums">
        <div className="sticky top-0 grid grid-cols-[minmax(0,1fr)_5rem_4rem] gap-2 bg-panel py-3 pr-2 text-right text-xs text-muted sm:grid-cols-[minmax(0,1fr)_6rem_6rem_4rem_6rem]">
          <span className="text-left">Produto</span>
          <span className="hidden sm:block">Venda</span>
          <span>Sobra</span>
          <span className="hidden sm:block">Meta</span>
          <span>Margem</span>
        </div>
        {lines.map((line) => {
          const { p, a } = line;
          const r = a.result;
          return (
            <button
              key={p.id}
              disabled={!r}
              onClick={() => select(p.id)}
              className="focus-ring grid min-h-14 w-full grid-cols-[minmax(0,1fr)_5rem_4rem] items-center gap-2 border-t border-line py-3 pr-2 text-right text-sm enabled:hover:bg-panel-inset disabled:text-muted sm:grid-cols-[minmax(0,1fr)_6rem_6rem_4rem_6rem]"
            >
              <span className="min-w-0 break-words text-left font-medium">
                {a.name}
                {r && (
                  <span className="mt-1 block text-xs font-normal text-muted sm:empty:hidden">
                    <span className="mr-2 sm:hidden">
                      {money(r.price)} · Meta {p.scenario.goal}%
                    </span>
                    {p.catalog?.simulated ? "Preço simulado" : !common && description(line)}
                  </span>
                )}
              </span>
              {r ? (
                <>
                  <span className="hidden sm:block">{money(r.price)}</span>
                  <span>{money(r.contribution)}</span>
                  <span className="hidden text-muted sm:block">{p.scenario.goal}%</span>
                  <strong className={marginColor(line)}>{percent(r.margin)}</strong>
                </>
              ) : (
                <span className="col-span-2 sm:col-span-4">Pendente</span>
              )}
            </button>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        Selecione um produto para simular a venda. A sobra ainda precisa cobrir despesas fixas.
        {lines[0]?.a.pricing.local && " Confira as tarifas da conta."}
        {lines.some(
          ({ p, a }) => !a.pricing.local && !p.listing.manual && p.listing.packageMode === "auto"
        ) && " O frete pode variar com a embalagem real."}
      </p>
    </Panel>
  );
}

export function CatalogTable({ lines, active, select, update, checked }: TableProps) {
  const [targets, setTargets] = useState<Record<number, Target>>({});
  const [sort, setSort] = useState(false);
  const [retry, bump] = useState(0);
  const save = useCallback(
    (id: number, target: Target) => setTargets((prev) => ({ ...prev, [id]: target })),
    []
  );
  const missingPrices = new Map(
    lines
      .filter((l) => l.a.pricing.local && !l.p.scenario.price.trim())
      .map((l) => [l.p.id, localMinimum(l.a.scenario, l.a.pricing, "target")])
  );
  const goalFor = (line: Line) => {
    if (line.a.pricing.local)
      return line.a.result ? line.a.result.target : (missingPrices.get(line.p.id) ?? null);
    if (line.p.id === active && line.a.result) return checked.pending ? undefined : checked.target;
    const t = targets[line.p.id];
    return line.a.listing.manual ? line.a.result?.target : t?.key === keyFor(line) ? t.value : undefined;
  };
  const local = lines[0]?.a.pricing.local;
  const available = lines.filter((l) => !l.p.scenario.price.trim() && goalFor(l));
  const sorted = sort
    ? [...lines].sort((a, b) => (b.a.result?.margin ?? -Infinity) - (a.a.result?.margin ?? -Infinity))
    : lines;
  function simulate(vals: Line[]) {
    update(
      lines.map((line) => {
        const { p } = line,
          value = goalFor(line);
        if (!value || !vals.includes(line)) return p;
        return {
          ...p,
          catalog: { sku: p.catalog?.sku || "", simulated: true },
          scenario: { ...p.scenario, price: value.toFixed(2).replace(".", ",") }
        };
      })
    );
  }
  return (
    <Panel className="min-w-0 space-y-3 p-4">
      {lines.map((line) =>
        local || (line.p.id === active && line.a.result) ? null : (
          <TargetQuote line={line} key={line.p.id + "-" + retry} save={save} />
        )
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Análise do catálogo</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setSort(!sort)}>
            <ArrowDownUp size={15} />
            {sort ? "Ordem original" : "Maior margem"}
          </Button>
          {!local &&
            lines.some((l) => l.pair?.main.failed || l.pair?.alternate.failed || goalFor(l) === null) && (
              <Button
                variant="ghost"
                onClick={() => {
                  for (const { pair } of lines) {
                    if (pair?.main.failed) pair.main.retry();
                    if (pair?.alternate.failed) pair.alternate.retry();
                  }
                  if (checked.failed) checked.retry();
                  setTargets({});
                  bump((n) => n + 1);
                }}
              >
                Recotar pendências
              </Button>
            )}
          {lines.some((l) => !l.p.scenario.price.trim()) && (
            <Button disabled={!available.length} onClick={() => simulate(available)}>
              Simular metas sem venda ({available.length})
            </Button>
          )}
        </div>
      </div>
      <CatalogSummary lines={lines} />
      <p className="text-xs text-muted">
        {local
          ? local.market === "amazon"
            ? "Amazon DBA · Confira as categorias e embalagens sugeridas."
            : local.market === "shopee"
              ? "Tarifas estimadas para CNPJ."
              : "As tarifas incluem o serviço de envio."
          : "Selecione o produto para ajustar anúncio e frete."}{" "}
        Preços simulados são projeções, sem pesquisa de mercado.
      </p>
      <div className="max-h-[max(560px,60vh)] overflow-auto rounded-control border border-line">
        <table className="w-full min-w-[780px] text-left text-sm tabular-nums [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right">
          <thead className="sticky top-0 z-10 bg-panel-inset text-xs">
            <tr>
              {[
                local ? "Produto" : "Produto e categoria",
                "Custo",
                "Venda (R$)",
                "Preço para a meta",
                local ? "Tarifas" : "Envio",
                "Sobra",
                "Margem"
              ].map((s) => (
                <th key={s} className="p-3">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((line) => {
              const { p, a, pair } = line;
              const goal = goalFor(line),
                r = a.result;
              const missing =
                a.pricing.local?.amazon?.error ||
                (!a.scenario.tax
                  ? "Confira o imposto"
                  : !local && !a.category && !p.listing.manual
                    ? pair?.main.message || "Buscando categoria…"
                    : !priceInReais(p.scenario.cost)
                      ? "Confira o custo"
                      : a.pricing.quarter && !a.pricing.credit
                        ? "Confira o crédito de ICMS"
                        : p.scenario.price && !r
                          ? pair?.main.message || "Confira valores"
                          : goal === null
                            ? "Meta indisponível"
                            : "");
              return (
                <tr
                  key={p.id}
                  className={"border-t border-line " + (p.id === active ? "bg-panel-inset" : "")}
                >
                  <td className="max-w-[270px] p-3">
                    <button
                      className="focus-ring block break-words text-left font-semibold underline-offset-4 hover:text-green-text hover:underline"
                      onClick={() => select(p.id)}
                    >
                      {a.name}
                    </button>
                    <span className="block text-xs text-muted">
                      {p.catalog?.sku && p.catalog.sku + (local ? "" : " · ")}
                      {local?.market === "amazon" && a.pricing.local?.amazon?.category && (
                        <span className="block">
                          {amazonCategories[a.pricing.local.amazon.category].label}
                          {!p.amazonCategory && " · sugerida"}
                        </span>
                      )}
                      {local
                        ? null
                        : p.listing.manual
                          ? "Manual"
                          : typeName(p.listing.listingTypeId) +
                            ((pair?.main.items?.length || 0) > 1
                              ? ""
                              : " · " + (a.category?.categoryName || "Categoria pendente"))}
                    </span>
                    {!local && !p.listing.manual && !!pair?.main.items && pair.main.items.length > 1 && (
                      <Select
                        className="mt-1 h-8 max-w-[225px] truncate border-transparent px-0 text-xs text-muted hover:border-line"
                        aria-label={"Categoria de " + a.name}
                        value={a.category?.categoryId || ""}
                        onChange={(e) =>
                          update(
                            lines.map(({ p: item }) =>
                              item.id === p.id
                                ? { ...item, listing: { ...item.listing, categoryId: e.target.value } }
                                : item
                            )
                          )
                        }
                      >
                        <option value="" disabled>
                          Escolha a categoria
                        </option>
                        {pair.main.items.map((c) => (
                          <option value={c.categoryId} key={c.categoryId}>
                            {[c.categoryName, ...c.categoryPath.slice(0, -1).map((n) => n.name)].join(" · ")}{" "}
                            · {c.categoryId}
                          </option>
                        ))}
                      </Select>
                    )}
                    {missing && (
                      <button className="block text-left text-xs text-warn" onClick={() => select(p.id)}>
                        {missing}
                      </button>
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2">
                    {priceInReais(p.scenario.cost) ? money(priceInReais(p.scenario.cost)!) : "—"}
                  </td>
                  <td className="w-28 p-2">
                    <Input
                      className="h-9 px-2 text-right"
                      aria-label={"Venda de " + a.name}
                      placeholder="—"
                      inputMode="decimal"
                      maxLength={24}
                      value={p.scenario.price}
                      onChange={(e) =>
                        update(
                          lines.map(({ p: item }) =>
                            item.id === p.id
                              ? {
                                  ...item,
                                  scenario: { ...item.scenario, price: e.target.value },
                                  catalog: item.catalog && { ...item.catalog, simulated: false }
                                }
                              : item
                          )
                        )
                      }
                    />
                    {p.catalog?.simulated && <span className="text-xs text-info">Simulação</span>}
                  </td>
                  <td className="p-3">
                    {goal ? (
                      <>
                        <strong className="whitespace-nowrap">{money(goal)}</strong>
                        <span className="block text-xs text-muted">{p.scenario.goal}%</span>
                        {!p.scenario.price.trim() && (
                          <button
                            className="text-xs text-green-text underline"
                            onClick={() => simulate([line])}
                          >
                            Simular
                          </button>
                        )}
                      </>
                    ) : missing || p.listing.manual ? (
                      "—"
                    ) : (
                      "Cotando…"
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2">
                    {r ? money(local ? r.channel : r.shipping) : "—"}
                    {!local && !p.listing.manual && (
                      <span className="block text-xs text-muted">
                        {a.row?.free ? "Grátis" : a.row ? "Padrão" : ""}
                        {a.row && p.listing.packageMode === "auto" ? " · est." : ""}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2">{r ? money(r.contribution) : "—"}</td>
                  <td className="p-3">
                    {r ? <span className={marginColor(line)}>{percent(r.margin)}</span> : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        {!local && "Envio estimado conforme a embalagem. "}A margem de contribuição ainda precisa cobrir as
        despesas fixas.
      </p>
    </Panel>
  );
}
