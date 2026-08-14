import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BarcodeWithdrawalPanel } from "@/components/BarcodeWithdrawalPanel";
import { YoutubeEmbed } from "@/components/YoutubeEmbed";
import { Kicker } from "@/components/hud";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function CodigoBarrasPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  const availableCount = await prisma.barcodePoolCode.count({ where: { status: "available" } });

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>CÓDIGO DE BARRA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>
          Retirar códigos para uso externo
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Retire uma quantidade de códigos do banco interno pra usar em um projeto fora do AutomaTruth.
        </p>
      </div>
      <BarcodeWithdrawalPanel availableCount={availableCount} />
      <div className="mt-6 max-w-2xl">
        <YoutubeEmbed videoId="GdRvhaRxfV8" title="Vídeo tutorial: Código de barra" />
      </div>
    </AppShell>
  );
}
