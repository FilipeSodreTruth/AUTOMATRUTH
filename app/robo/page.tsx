import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { HelpLink } from "@/components/HelpLink";
import { Kicker } from "@/components/hud";
import { RobotImagesPanel } from "@/components/RobotImagesPanel";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";

export default async function RoboPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  // Status do robo derivado das imagens do projeto: ultima foto recebida +
  // quantas ainda estao na fila de geracao.
  const [lastPhoto, generatingCount] = await Promise.all([
    prisma.productImage.findFirst({
      where: { productReview: { projectId: project.id }, status: { in: ["approved", "pending_review"] } },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true }
    }),
    prisma.productImage.count({
      where: { productReview: { projectId: project.id }, status: "generating" }
    })
  ]);

  return (
    <AppShell role={user.role}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Robô de fotos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Gera as fotos 1 e 4 no seu computador, sem custo.
          </p>
        </div>
        <HelpLink section="robo" />
      </div>
      <div className="max-w-2xl">
        <RobotImagesPanel
          isAdmin={isAdmin(user)}
          lastPhotoAt={lastPhoto?.updatedAt?.toISOString() ?? null}
          generatingCount={generatingCount}
        />
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
