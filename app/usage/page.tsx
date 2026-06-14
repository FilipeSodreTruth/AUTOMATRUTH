import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");

function resetsLabel(date: Date | null) {
  if (!date) return "";
  const ms = date.getTime() - Date.now();
  if (ms <= 0) return "ja resetou";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `reseta em ${h}h${String(m).padStart(2, "0")}` : `reseta em ${m}min`;
}

function RateBar({ label, percent, windowMin, resetsAt }: { label: string; percent: number | null; windowMin: number | null; resetsAt: Date | null }) {
  const pct = Math.max(0, Math.min(100, percent ?? 0));
  const danger = pct >= 80;
  const warn = pct >= 50;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
        <span className="text-slate-500 dark:text-slate-400">
          {percent ?? 0}% {resetsAt ? `· ${resetsLabel(resetsAt)}` : ""}
        </span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-full rounded-full ${danger ? "bg-red-500" : warn ? "bg-amber-500" : "bg-emerald-500"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default async function UsagePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  // Snapshot de limites do proprio usuario (cada pessoa tem a conta Codex dela).
  const usage = await prisma.codexUsage.findUnique({ where: { id: user.id } });

  const images = await prisma.productImage.findMany({
    where: { tokensTotal: { not: null } },
    select: {
      tokensTotal: true,
      productReview: {
        select: { id: true, originalName: true, project: { select: { name: true, ownerId: true } } }
      }
    }
  });
  const visible = images.filter((i) => isAdmin(user) || i.productReview.project?.ownerId === user.id);

  const totalTokens = visible.reduce((n, i) => n + (i.tokensTotal || 0), 0);
  const totalImages = visible.length;
  const avg = totalImages ? Math.round(totalTokens / totalImages) : 0;

  const byProject = new Map<string, { name: string; tokens: number; images: number }>();
  const byProduct = new Map<string, { name: string; tokens: number; images: number }>();
  for (const i of visible) {
    const projName = i.productReview.project?.name || "(sem projeto)";
    const pj = byProject.get(projName) || { name: projName, tokens: 0, images: 0 };
    pj.tokens += i.tokensTotal || 0;
    pj.images += 1;
    byProject.set(projName, pj);

    const pid = i.productReview.id;
    const pd = byProduct.get(pid) || { name: i.productReview.originalName, tokens: 0, images: 0 };
    pd.tokens += i.tokensTotal || 0;
    pd.images += 1;
    byProduct.set(pid, pd);
  }
  const projectRows = [...byProject.values()].sort((a, b) => b.tokens - a.tokens);
  const productRows = [...byProduct.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 30);

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Uso do Codex (imagens)</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Geracao de imagens pela assinatura Codex - sem custo por imagem; o "gasto" e o % das janelas de limite.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card className="p-5">
          <h2 className="mb-4 text-base font-semibold">Limites da assinatura</h2>
          {usage ? (
            <div className="space-y-4">
              <RateBar
                label={`Janela de ${usage.primaryWindowMin ? Math.round(usage.primaryWindowMin / 60) : 5}h (a "sessao")`}
                percent={usage.primaryPercent}
                windowMin={usage.primaryWindowMin}
                resetsAt={usage.primaryResetsAt}
              />
              <RateBar
                label={`Janela semanal (${usage.secondaryWindowMin ? Math.round(usage.secondaryWindowMin / 1440) : 7} dias)`}
                percent={usage.secondaryPercent}
                windowMin={usage.secondaryWindowMin}
                resetsAt={usage.secondaryResetsAt}
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Plano: {usage.planType || "-"} · atualizado {new Date(usage.updatedAt).toLocaleString("pt-BR")}
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Sem dados ainda. Rode o robo de imagens para popular os limites.</p>
          )}

          <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-100 dark:border-slate-800 pt-4 text-center">
            <div>
              <p className="text-2xl font-bold">{fmt(totalImages)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">imagens</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{fmt(totalTokens)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">tokens</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{fmt(avg)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">por imagem</p>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-4 text-base font-semibold">Por projeto</h2>
          {projectRows.length ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 dark:text-slate-400">
                  <th className="pb-2">Projeto</th>
                  <th className="pb-2 text-right">Imagens</th>
                  <th className="pb-2 text-right">Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {projectRows.map((r) => (
                  <tr key={r.name}>
                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200">{r.name}</td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-300">{fmt(r.images)}</td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-300">{fmt(r.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma imagem gerada ainda.</p>
          )}
        </Card>
      </div>

      <Card className="mt-6 p-5">
        <h2 className="mb-4 text-base font-semibold">Por produto (top 30)</h2>
        {productRows.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 dark:text-slate-400">
                <th className="pb-2">Produto</th>
                <th className="pb-2 text-right">Imagens</th>
                <th className="pb-2 text-right">Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {productRows.map((r, idx) => (
                <tr key={idx}>
                  <td className="py-2 font-medium text-slate-800 dark:text-slate-200">{r.name}</td>
                  <td className="py-2 text-right text-slate-600 dark:text-slate-300">{fmt(r.images)}</td>
                  <td className="py-2 text-right text-slate-600 dark:text-slate-300">{fmt(r.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma imagem gerada ainda.</p>
        )}
      </Card>
    </AppShell>
  );
}
