import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { AuditLogPanel } from "@/components/AuditLogPanel";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";
import { IntegrationsPanel } from "@/components/IntegrationsPanel";
import { Kicker } from "@/components/hud";
import { SettingsForm } from "@/components/SettingsForm";
import { TeamsPanel } from "@/components/TeamsPanel";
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
        select: { id: true, email: true, name: true, role: true, createdAt: true, teamId: true, _count: { select: { projects: true } } }
      })
    : [];
  const auditLogs = isAdmin(user)
    ? await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : [];
  const teamRows = isAdmin(user)
    ? await prisma.team.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, keyEnvVar: true, active: true, _count: { select: { members: true } } },
      })
    : [];
  const teams = teamRows.map((t) => ({
    id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, active: t.active,
    keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim()), members: t._count.members,
  }));

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>CONFIGURACOES</Kicker>
        <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Configuracoes</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Configure integrações, limites de titulo e regras de score. (Os webhooks são fallback legado — o caminho principal é a API direta do Mercado Livre.)
        </p>
      </div>
      <div className="grid gap-6">
        <IntegrationsPanel />
        <BlingProjectPanel showOwnApp={isAdmin(user)} />
        {isAdmin(user) && <TeamsPanel teams={teams} />}
        {isAdmin(user) && (
          <UsersPanel
            users={users.map((row) => ({
              id: row.id,
              email: row.email,
              name: row.name,
              role: row.role,
              createdAt: row.createdAt.toISOString(),
              projects: row._count.projects,
              teamId: row.teamId,
            }))}
            currentUserId={user.id}
            teams={teams.map((t) => ({ id: t.id, name: t.name }))}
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
