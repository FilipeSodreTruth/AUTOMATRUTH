import { pricingFields } from "@/lib/portal-pricing";
import { notFound, redirect } from "next/navigation";
import Preview from "./Preview";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
export default async function Portal({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const id = (await searchParams).project;
  if (!id) redirect("/projects");
  if (!id || typeof id !== "string") notFound();
  const project = await prisma.project.findFirst({
    where: { id, deletedAt: null, archivedAt: null },
    select: { id: true, name: true, ownerId: true, portal: { select: { pricingFields: true } } }
  });
  if (!project) notFound();
  const user = await getSessionUser();
  if (!user || !(await ensureProjectAccess(user, project))) notFound();
  const fields = project.portal?.pricingFields.includes("price_review")
    ? pricingFields : pricingFields.filter(f => f !== "price_review");
  return <Preview id={id} name={project.name} viewer={false} fields={fields} />;
}
