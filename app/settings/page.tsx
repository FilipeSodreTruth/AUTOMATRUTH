import { AppShell } from "@/components/AppShell";
import { SettingsForm } from "@/components/SettingsForm";
import { prisma } from "@/lib/prisma";

export default async function SettingsPage() {
  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Configuracoes</h1>
        <p className="mt-1 text-sm text-slate-600">Configure webhooks do n8n, limites de titulo e regras de score.</p>
      </div>
      <SettingsForm setting={setting} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
