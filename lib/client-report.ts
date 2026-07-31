// Relatorio comercial por CONTA cliente: uso (ledgers) x custo de IA (USD do
// PaidImageLog) x receita (CreditGrant.amountBrl) x margem. PURO: quem busca no
// banco e a pagina; aqui so entra numero, entao a regra de margem e testavel
// sem Prisma e vale igual para tela, teste e qualquer futuro export.
import type { ClientUsage } from "@/lib/client-account-db";
import { usdToBrl } from "@/lib/image-cost";

export type ClientReportRow = {
  usage: ClientUsage;
  costUsd: number;
  costBrl: number;
  revenueBrl: number;
  marginBrl: number;
  marginPct: number | null; // null = sem receita registrada (nao divide por zero)
};

export function buildClientReportRow(input: {
  usage: ClientUsage;
  costUsd: number;
  revenueBrl: number;
  brlPerUsd: number;
}): ClientReportRow {
  const costBrl = usdToBrl(input.costUsd, input.brlPerUsd);
  const marginBrl = input.revenueBrl - costBrl;
  return {
    usage: input.usage,
    costUsd: input.costUsd,
    costBrl,
    revenueBrl: input.revenueBrl,
    marginBrl,
    marginPct: input.revenueBrl > 0 ? (marginBrl / input.revenueBrl) * 100 : null,
  };
}

export type ClientReportTotals = {
  contas: number;
  totalCredits: number;
  consumed: number;
  balance: number;
  reserved: number;
  costUsd: number;
  costBrl: number;
  revenueBrl: number;
  marginBrl: number;
  marginPct: number | null;
};

// Rodape: o pct do total e recalculado sobre a receita somada — media dos pcts
// das linhas daria peso igual a um cliente de R$ 100 e a um de R$ 10.000.
export function sumClientReport(rows: ClientReportRow[]): ClientReportTotals {
  const totals = rows.reduce(
    (acc, row) => ({
      totalCredits: acc.totalCredits + row.usage.totalCredits,
      consumed: acc.consumed + row.usage.consumed,
      balance: acc.balance + row.usage.balance,
      reserved: acc.reserved + row.usage.reserved,
      costUsd: acc.costUsd + row.costUsd,
      costBrl: acc.costBrl + row.costBrl,
      revenueBrl: acc.revenueBrl + row.revenueBrl,
    }),
    { totalCredits: 0, consumed: 0, balance: 0, reserved: 0, costUsd: 0, costBrl: 0, revenueBrl: 0 }
  );
  const marginBrl = totals.revenueBrl - totals.costBrl;
  return {
    ...totals,
    contas: rows.length,
    marginBrl,
    marginPct: totals.revenueBrl > 0 ? (marginBrl / totals.revenueBrl) * 100 : null,
  };
}
