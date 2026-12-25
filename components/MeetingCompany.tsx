"use client";
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { money } from "@/lib/utils";
import { Input, Select } from "@/components/ui";
import {
  annualRevenue,
  cleanCnpj,
  emptyFiscal,
  revenue,
  simplesCommerce,
  validCnpj,
  type Company,
  type Fiscal
} from "@/lib/meeting-tax";

export function MeetingCompany({
  fiscal,
  change,
  summary,
  cnpj,
  setCnpj,
  client,
  setClient,
  found
}: {
  summary?: string;
  fiscal: Fiscal;
  change: (next: Fiscal) => void;
  cnpj: string;
  setCnpj: (value: string) => boolean;
  client: string;
  setClient: (value: string) => void;
  found: (c: Company) => void;
}) {
  const [company, setCompany] = useState<Company>();
  const [message, setMessage] = useState("");
  const id = cleanCnpj(cnpj);
  useEffect(() => {
    if (!validCnpj(id)) return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch("/api/pre-venda/empresa", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cnpj: id }),
          signal: controller.signal
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !data.company) throw new Error();
        setCompany(data.company);
        setMessage("");
        found(data.company);
      } catch {
        if (!controller.signal.aborted)
          setMessage("Consulta indisponível. Confira o CNPJ ou escolha o regime com o cliente.");
      }
    }, 400);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [id, found]);
  const simple = fiscal.mode === "simples";
  const estimated = !!fiscal.mode && fiscal.mode !== "manual";
  const mei = fiscal.mode === "mei";
  const real = fiscal.mode === "real";
  const band = simplesCommerce(annualRevenue(fiscal));
  const loading = message === "Consultando…";
  return (
    <Panel className="px-4 text-sm sm:px-5">
      <div className="flex flex-wrap items-center gap-3 py-5">
        <Building2 size={20} className="text-green-text" />
        <h2 className="text-lg font-semibold">Empresa e impostos</h2>
        {summary && (
          <span className="ml-auto text-sm font-medium text-green-text">
            {summary}
            {simple && band && " · faixa " + band.band}
          </span>
        )}
      </div>
      <div className="space-y-5 pb-6">
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <label>
            CNPJ da empresa
            <Input
              className="mt-1"
              placeholder="00.000.000/0000-00"
              value={cnpj}
              onChange={(e) => {
                const value = e.target.value;
                if (!setCnpj(value)) return;
                const next = cleanCnpj(value);
                if (id === next) return;
                setCompany(undefined);
                setMessage(
                  validCnpj(next) ? "Consultando…" : next.length >= 14 ? "Confira os dígitos do CNPJ." : ""
                );
              }}
            />
          </label>
          <label>
            Regime a confirmar
            <Select
              className="mt-1"
              value={fiscal.mode}
              disabled={loading}
              onChange={(e) => change({ ...emptyFiscal, mode: e.target.value })}
            >
              <option value="">Selecione o regime</option>
              <option value="simples">Simples Nacional · comércio</option>
              <option value="presumido">Lucro Presumido · comércio</option>
              <option value="mei">MEI</option>
              <option value="real">Lucro Real</option>
              <option value="manual">Alíquota informada</option>
            </Select>
          </label>
          {estimated ? (
            <label>
              {simple
                ? fiscal.monthly
                  ? "Média mensal aproximada (R$)"
                  : "Receita dos 12 meses anteriores (R$)"
                : mei
                  ? "Faturamento mensal previsto (R$)"
                  : real
                    ? "Receita do período (R$)"
                    : "Receita do trimestre completo (R$)"}
              <Input
                className="mt-1"
                inputMode="decimal"
                placeholder="Ex. 600.000,00"
                value={fiscal.amount}
                onChange={(e) => change({ ...fiscal, amount: e.target.value })}
              />
            </label>
          ) : fiscal.mode ? (
            <label>
              Carga efetiva confirmada (%)
              <Input
                className="mt-1"
                value={fiscal.manual}
                inputMode="decimal"
                onChange={(e) => change({ ...fiscal, manual: e.target.value })}
              />
            </label>
          ) : null}
          <label>
            Cliente no relatório
            <Input
              className="mt-1"
              value={client}
              placeholder="Nome ou empresa"
              maxLength={120}
              onChange={(e) => setClient(e.target.value)}
            />
          </label>
          {simple && (
            <div className="sm:col-span-2 sm:flex sm:items-end sm:gap-4">
              <label className="block min-w-48">
                Base da simulação
                <Select
                  className="mt-1"
                  value={fiscal.monthly ? "month" : "year"}
                  onChange={(e) =>
                    change({ ...fiscal, monthly: e.target.value === "month", amount: "", confirmed: false })
                  }
                >
                  <option value="year">Total dos 12 meses</option>
                  <option value="month">Estimar pela média mensal</option>
                </Select>
              </label>
              {fiscal.monthly && (
                <p className="mt-2 text-xs leading-relaxed text-warn">
                  Média × 12{annualRevenue(fiscal) > 0 ? " ≈ " + money(annualRevenue(fiscal)) : ""}. Confirme
                  a receita real com o contador antes de definir preços.
                </p>
              )}
            </div>
          )}
        </div>
        {!fiscal.mode && (
          <p className="text-xs text-muted">
            O CNPJ sugere o regime. A alíquota depende da receita e da operação.
          </p>
        )}
        <div role="status" className="text-xs text-muted empty:hidden">
          {message}
          {company && (
            <p>
              <b className="text-ink">{company.name}</b> · {company.uf} · {company.status} ·{" "}
              {company.activity} · {company.source}
              {company.mei
                ? " · MEI"
                : company.simples
                  ? " · Optante pelo Simples"
                  : company.simples === false
                    ? " · Fora do Simples"
                    : " · Opção desconhecida"}
              {company.history && " · Histórico fiscal de " + company.history + " (confirme o regime atual)"}
            </p>
          )}
        </div>
        {real && (
          <label className="block max-w-sm">
            Tributos líquidos do mesmo período (R$)
            <Input
              className="mt-1"
              value={fiscal.manual}
              inputMode="decimal"
              onChange={(e) => change({ ...fiscal, manual: e.target.value })}
            />
          </label>
        )}
        {estimated && (
          <>
            <label className="flex items-start gap-2 text-sm">
              <input
                className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                type="checkbox"
                checked={fiscal.confirmed}
                onChange={(e) => change({ ...fiscal, confirmed: e.target.checked })}
              />
              {mei
                ? "Confirmo MEI exclusivamente de comércio em 2026. Ratear o DAS fixo de R$ 82,05 pela receita prevista."
                : real
                  ? "Usar a carga média histórica da empresa como hipótese para este produto. O Lucro Real depende do resultado e dos créditos."
                  : simple
                    ? "Confirmo Simples com 12 meses completos, revenda comum no Anexo I e ICMS no DAS, sem ST, monofásico ou outras exceções."
                    : "Confirmo Lucro Presumido em 2026, só revenda interna comum, sem outras receitas, benefícios ou regimes especiais. PIS/Cofins cumulativos e dispensa de IBS/CBS."}
            </label>
            {simple && band && !summary && (
              <p>
                Anexo I · faixa {band.band} · alíquota efetiva estimada de{" "}
                <b>{band.percent.toFixed(2).replace(".", ",")}%</b>
              </p>
            )}
            {!mei &&
              !real &&
              fiscal.amount &&
              !(simple ? band : revenue(fiscal.amount) > 0 && revenue(fiscal.amount) <= 1250000) && (
                <p className="text-warn">
                  Informe uma receita positiva até {simple ? "R$ 3.600.000" : "R$ 1.250.000"} ou use a
                  alíquota confirmada para casos fora dessa simulação.
                </p>
              )}
          </>
        )}
      </div>
    </Panel>
  );
}
