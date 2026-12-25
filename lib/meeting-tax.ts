import { blankSale, calculateSaleAmounts } from "./sales-viability";
export function cleanCnpj(raw: string) {
  return raw.toUpperCase().replace(/[.\/\s-]/g, "");
}

export function validCnpj(id: string) {
  if (!/^[A-Z0-9]{12}\d{2}$/.test(id) || /^(.)\1+$/.test(id)) return false;
  for (const len of [12, 13]) {
    const sum = Array.from(id.slice(0, len)).reduce(
      (a, c, i) => a + (c.charCodeAt(0) - 48) * (2 + ((len - 1 - i) % 8)),
      0
    );
    if ((11 - (sum % 11)) % 10 !== Number(id[len])) return false;
  }
  return true;
}

export type Company = {
  name: string;
  uf: string;
  activity: string;
  status: string;
  source: string;
  simples: boolean | null;
  mei: boolean | null;
  history: string;
};

export function readCompany(id: string, raw: any, source: string): Company | null {
  const site = raw?.estabelecimento;
  if ((site?.cnpj ?? raw?.cnpj) !== id || !raw?.razao_social) return null;
  const flag = (v: unknown) => (v === true || v === "Sim" ? true : v === false || v === "Não" ? false : null);
  const history = Array.isArray(raw.regime_tributario)
    ? raw.regime_tributario
        .filter((r: any) => r?.ano && (r.forma_de_tributacao || r.forma_de_tributação))
        .sort((a: any, b: any) => Number(b.ano) - Number(a.ano))[0]
    : null;
  return {
    name: String(raw.razao_social),
    source,
    status: String(site?.situacao_cadastral ?? raw.descricao_situacao_cadastral ?? ""),
    uf: String(site?.estado?.sigla ?? raw.uf ?? ""),
    activity: String(site?.atividade_principal?.descricao ?? raw.cnae_fiscal_descricao ?? ""),
    simples: flag(site ? raw.simples?.simples : raw.opcao_pelo_simples),
    mei: flag(site ? raw.simples?.mei : raw.opcao_pelo_mei),
    history: history
      ? String(history.ano) + " · " + String(history.forma_de_tributacao ?? history.forma_de_tributação)
      : ""
  };
}

export function revenue(raw: string) {
  const value = raw.trim().replace(/^R\$\s*/, "");
  if (!/^(?:\d{1,10}|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) return NaN;
  return Number(value.replaceAll(".", "").replace(",", "."));
}

// LC 123, art. 18 e Anexo I. Escopo limitado a revenda comum com ICMS no DAS.
export function simplesCommerce(rbt12: number) {
  const bands = [
    [180000, 4, 0],
    [360000, 7.3, 5940],
    [720000, 9.5, 13860],
    [1800000, 10.7, 22500],
    [3600000, 14.3, 87300]
  ];
  const index = bands.findIndex(([limit]) => rbt12 <= limit);
  if (index < 0 || !(rbt12 > 0)) return null;
  const [, rate, deduction] = bands[index];
  return { band: index + 1, rate, deduction, percent: rate - (100 * deduction) / rbt12 };
}

export const emptyFiscal = { mode: "", amount: "", confirmed: false, manual: "", monthly: false };
export type Fiscal = typeof emptyFiscal;
export function annualRevenue(f: Fiscal) {
  const cents = Math.round(revenue(f.amount) * 100);
  return (cents * (f.monthly ? 12 : 1)) / 100;
}

export function suggestedMode(company: Company) {
  if (company.mei) return "mei";
  if (company.simples && company.mei === false) return "simples";
  if (company.simples === false && /presumido/i.test(company.history)) return "presumido";
  if (company.simples === false && /real/i.test(company.history)) return "real";
  return "";
}

export function fiscalRate(f: Fiscal, icms: string) {
  if (!f.mode) return "";
  if (f.mode === "simples") {
    const estimate = simplesCommerce(annualRevenue(f));
    return f.confirmed && estimate ? estimate.percent.toFixed(2) : "";
  }
  if (f.mode === "presumido") {
    const quarter = revenue(f.amount);
    const state = Number(icms.replace(",", "."));
    if (!(f.confirmed && quarter > 0 && quarter <= 1250000 && /^\d{1,2}([.,]\d{1,2})?$/.test(icms) && state > 0))
      return "";
    const value = Math.round(quarter * 100);
    return (
      calculateSaleAmounts(
        { ...blankSale, price: quarter.toFixed(2), state: icms, commission: "0", cost: "0", credit: "0" },
        value
      ).result?.rate.toFixed(2) ?? ""
    );
  }
  if (f.mode === "mei" || f.mode === "real") {
    const amount = revenue(f.amount);
    const taxes = f.mode === "mei" ? 82.05 : revenue(f.manual);
    return f.confirmed && amount > 0 && taxes >= 0 && taxes <= amount ? ((100 * taxes) / amount).toFixed(2) : "";
  }
  return f.manual;
}

// Para a margem, conservar a razão entre tributos e receita, sem usar o percentual exibido.
export function fiscalShare(f: Fiscal) {
  const amount = f.mode === "simples" ? annualRevenue(f) : revenue(f.amount);
  if (!f.confirmed || !(amount > 0)) return undefined;
  const revenueCents = Math.round(amount * 100);
  if (f.mode === "simples") {
    const band = simplesCommerce(amount);
    if (!band) return undefined;
    return {
      revenueCents: revenueCents * 10000,
      taxCents: revenueCents * Math.round(band.rate * 100) - band.deduction * 1000000
    };
  }
  if (f.mode === "mei" || f.mode === "real")
    return { revenueCents, taxCents: f.mode === "mei" ? 8205 : Math.round(revenue(f.manual) * 100) };
}
