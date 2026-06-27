import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { AuditLogPanel } from "@/components/AuditLogPanel";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";
import { IntegrationsPanel } from "@/components/IntegrationsPanel";
import { SettingsForm } from "@/components/SettingsForm";
import { UsersPanel } from "@/components/UsersPanel";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  const users = isAdmin(user)
    ? await prisma.user.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true, name: true, role: true, createdAt: true, _count: { select: { projects: true } } }
      })
    : [];
  const auditLogs = isAdmin(user)
    ? await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : [];

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Configuracoes</h1>
        <p className="mt-1 text-sm text-slate-600">Configure integrações, limites de titulo e regras de score. (Os webhooks são fallback legado — o caminho principal é a API direta do Mercado Livre.)</p>
      </div>
      <div className="grid gap-6">
        <IntegrationsPanel />
        <BlingProjectPanel />
        {isAdmin(user) && (
          <UsersPanel
            users={users.map((row) => ({
              id: row.id,
              email: row.email,
              name: row.name,
              role: row.role,
              createdAt: row.createdAt.toISOString(),
              projects: row._count.projects
            }))}
            currentUserId={user.id}
          />
        )}
        {isAdmin(user) && (
          <AuditLogPanel
            rows={auditLogs.map((row) => ({
              id: row.id,
              action: row.action,
              actorEmail: row.actorEmail,
              targetType: row.targetType,
              targetName: row.targetName,
              detail: row.detail,
              createdAt: row.createdAt.toISOString()
            }))}
          />
        )}
        <SettingsForm setting={setting} />
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
