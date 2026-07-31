import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ClientesManager, type ClienteRow } from "@/components/clientes/ClientesManager";
import { Kicker } from "@/components/hud";
import { getAccountUsage } from "@/lib/client-account-db";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Quantos consumos aparecem no detalhe de cada conta (o ledger completo mora no banco).
const CONSUMOS_NA_TELA = 20;

// Tela comercial das contas cliente. O uso vem das MESMAS funcoes que as rotas
// usam (getAccountUsage), nao de um fetch da propria API: uma chamada HTTP para
// si mesma custaria um round-trip e perderia o cookie da sessao.
export default async function ClientesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const accounts = await prisma.clientAccount.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      users: {
        select: { id: true, email: true, name: true, team: { select: { name: true } } },
        orderBy: { email: "asc" },
      },
      grants: { orderBy: { createdAt: "desc" } },
    },
  });

  const rows: ClienteRow[] = await Promise.all(
    accounts.map(async (account) => {
      const [usage, consumptions] = await Promise.all([
        getAccountUsage(account.id),
        prisma.creditConsumption.findMany({
          where: { clientAccountId: account.id },
          orderBy: { createdAt: "desc" },
          take: CONSUMOS_NA_TELA,
        }),
      ]);
      return {
        id: account.id,
        name: account.name,
        notes: account.notes,
        suspended: account.suspendedAt !== null,
        createdAt: account.createdAt.toISOString(),
        usage: usage
          ? {
              state: usage.state,
              totalCredits: usage.totalCredits,
              consumed: usage.consumed,
              balance: usage.balance,
              reserved: usage.reserved,
              importAvailable: usage.importAvailable,
              validUntil: usage.validUntil?.toISOString() ?? null,
              graceUntil: usage.graceUntil?.toISOString() ?? null,
            }
          : null,
        users: account.users.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          teamName: u.team?.name ?? null,
        })),
        grants: account.grants.map((grant) => ({
          id: grant.id,
          credits: grant.credits,
          accessDays: grant.accessDays,
          amountBrl: grant.amountBrl,
          grantedByEmail: grant.grantedByEmail,
          note: grant.note,
          createdAt: grant.createdAt.toISOString(),
        })),
        consumptions: consumptions.map((row) => ({
          id: row.id,
          productName: row.productName,
          projectName: row.projectName,
          userEmail: row.userEmail,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    })
  );

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>COMERCIAL</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Clientes</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Contas cliente, pacotes de cadastros vendidos e os logins de cada conta.
        </p>
      </div>
      <ClientesManager accounts={rows} />
    </AppShell>
  );
}
