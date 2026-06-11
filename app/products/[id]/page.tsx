import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { MercadoLivreCandidateCard } from "@/components/MercadoLivreCandidateCard";
import { ManualMlLinkPanel } from "@/components/ManualMlLinkPanel";
import { ProductPhotoGptButton } from "@/components/ProductPhotoGptButton";
import { ProductSheetDataPanel } from "@/components/ProductSheetDataPanel";
import { ScoreSafetyPanel } from "@/components/ScoreSafetyPanel";
import { SkipProductButton } from "@/components/SkipProductButton";
import { StatusTimeline } from "@/components/StatusTimeline";
import { candidateImageUrls } from "@/lib/candidate-media";
import { fromJsonString } from "@/lib/json";
import { resolveCandidateMainLink } from "@/lib/ml-links";
import { prisma } from "@/lib/prisma";

export default async function ProductReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: {
      candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }] },
      decisions: { orderBy: { createdAt: "desc" } },
      aiGenerations: { orderBy: { createdAt: "desc" } },
      exports: { orderBy: { createdAt: "desc" } },
      webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
    }
  });
  if (!product) notFound();
  const latestDecision = product.decisions[0];
  const linkedCandidate = latestDecision?.candidateId ? product.candidates.find((item) => item.id === latestDecision.candidateId) : null;
  const selectedCandidate = linkedCandidate ?? product.candidates[0];
  const allProducts = await prisma.productReview.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, status: true }
  });
  const currentIndex = allProducts.findIndex((item) => item.id === product.id);
  const pendingCount = allProducts.filter((item) => item.status === "pending_review").length;
  const latestResolved = fromJsonString<Record<string, unknown>>(product.webhookLogs[0]?.payload, {});
  const manualDescription = String(latestResolved.descricao_do_link_origem === "manual" ? latestResolved.descricao_do_link ?? "" : "");
  const manualLink = String(latestResolved.descricao_do_link_origem === "manual" ? latestResolved.descricao_do_link_url ?? "" : "");
  const latestAi = product.aiGenerations[0];
  const photoDescription = htmlToPlainText(latestAi?.descriptionHtml ?? "");
  const photoImageUrls = candidateImageUrls(linkedCandidate);
  const photoDisabledReason = !linkedCandidate
    ? "Vincule um anuncio antes de criar foto no GPT."
    : photoImageUrls.length === 0
      ? "O anuncio vinculado nao tem fotos disponiveis."
      : !photoDescription
        ? "Gere ou salve a descricao antes de criar foto no GPT."
        : "";

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">{product.originalName}</h1>
        <p className="mt-1 text-sm text-slate-600">SKU {product.sku ?? "-"} · Row ID {product.rowId}</p>
      </div>
      <div className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-soft">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-slate-900">Revisao {currentIndex + 1 > 0 ? currentIndex + 1 : "-"} de {allProducts.length}</p>
          <p className="text-sm text-slate-600">{pendingCount} produto{pendingCount === 1 ? "" : "s"} pendente{pendingCount === 1 ? "" : "s"}</p>
          <SkipProductButton productId={product.id} />
          <ProductPhotoGptButton
            productTitle={latestAi?.titleSeo || product.originalName}
            description={photoDescription}
            candidateId={linkedCandidate?.id}
            imageUrls={photoImageUrls}
            marketplaceUrl={linkedCandidate ? resolveCandidateMainLink(linkedCandidate) : ""}
            disabledReason={photoDisabledReason}
          />
          <div className="h-2 min-w-48 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-slate-900" style={{ width: `${allProducts.length ? ((currentIndex + 1) / allProducts.length) * 100 : 0}%` }} />
          </div>
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <div className="space-y-6">
          <ProductSheetDataPanel product={product} />
          <ScoreSafetyPanel product={product} candidate={selectedCandidate} />
          <StatusTimeline decisions={product.decisions} ai={product.aiGenerations} exports={product.exports} />
        </div>
        <div className="space-y-6">
          <ManualMlLinkPanel productId={product.id} initialDescription={manualDescription} initialLink={manualLink} />
          <section>
            <h2 className="mb-3 text-base font-semibold">Candidatos Mercado Livre</h2>
            <div className="space-y-4">
              {product.candidates.map((candidate) => <MercadoLivreCandidateCard key={candidate.id} productId={product.id} candidate={candidate} />)}
              {product.candidates.length === 0 && <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Nenhum candidato recebido do n8n.</div>}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function htmlToPlainText(value: string) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const dynamic = "force-dynamic";
