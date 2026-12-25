import { prisma } from "@/lib/prisma";
import { fromJsonString } from "@/lib/json";
import { comAvisoIlustrativo } from "@/lib/erp-export-shared";
import { descriptionHtmlForExport } from "@/lib/ai-copy";
import { portalPrices } from "@/lib/portal-pricing-db";
import Catalog from "./Catalog";
import type { ReviewView } from "@/lib/review";

export default async function Preview({ id, name, viewer, fields, review }: { id: string; name: string; viewer: boolean; fields: string[]; review?: ReviewView }) {
  const products = await prisma.productReview.findMany({
    where: { projectId: id },
    orderBy: [{ originalName: "asc" }, { id: "asc" }],
    select: {
      id: true, originalName: true, sku: true, parentSku: true, shareParentDescription: true,
      ownImages: true, plainPrintMode: true, images: {
        where: { status: { in: ["approved", "pending_review"] }, publicUrl: { not: null } },
        select: { slot: true, publicUrl: true }, orderBy: { slot: "asc" }
      },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1,
        select: { titleSeo: true, descriptionHtml: true, promptUsed: true } }
    }
  });
  const prices = await portalPrices(id, fields);
  const parents = new Map(products.filter(p => p.sku && p.shareParentDescription).map(p => [p.sku, p.aiGenerations[0]]));
  const items = products.map(p => {
    const copy = p.aiGenerations[0];
    const source = (p.parentSku && parents.get(p.parentSku)) || copy;
    const html = comAvisoIlustrativo(source ? descriptionHtmlForExport(source) : "", p.plainPrintMode);
    const own = fromJsonString<string[]>(p.ownImages, []);
    const photos = own.length ? own : p.images.map(image => image.publicUrl);
    return {
      id: p.id, prices: prices.get(p.id) ?? [], sku: p.sku, title: copy?.titleSeo?.trim() || p.originalName,
      photos: photos.filter((url): url is string => typeof url === "string" && /^https?:\/\//i.test(url)),
      description: html.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n").replace(/<li>/gi, "• ")
        .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim()
    };
  });
  return <Catalog name={name} viewer={viewer} items={items} review={review} />;
}
