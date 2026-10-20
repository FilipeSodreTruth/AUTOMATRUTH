import { NextResponse } from "next/server";
import { buildProductTitlePrompt, FINAL_MANUAL_DESCRIPTION_MARKER, generateCopyWithAi } from "@/lib/ai-copy";
import { prisma } from "@/lib/prisma";
import { findTitlePatternExamples } from "@/lib/title-pattern-reference";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json().catch(() => null);
  const description = typeof payload?.description === "string" ? payload.description : "";
  if (description.trim().length < 40) {
    return NextResponse.json({ ok: false, error: "Cole uma descrição com mais detalhes antes de salvar (mínimo de 40 caracteres)." }, { status: 400 });
  }

  try {
    const product = await prisma.productReview.findUnique({ where: { id } });
    if (!product) return NextResponse.json({ ok: false, error: "Produto não encontrado." }, { status: 404 });

    const examples = await findTitlePatternExamples(product.projectId, product.originalName, id).catch(() => []);
    const prompt = buildProductTitlePrompt(product, description, examples);
    const result = await generateCopyWithAi(prompt, [], { titleOnly: true });
    // Texto normal: preserva palavras e linhas, sem executar HTML informado.
    const escaped = description.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const descriptionHtml = `<p>${escaped.replace(/\r\n?|\n/g, "<br>")}</p>`;
    const generation = await prisma.$transaction(async (tx) => {
      const saved = await tx.aiGeneration.create({
        data: {
          productReviewId: id,
          titleSeo: result.titleSeo,
          descriptionHtml,
          promptUsed: FINAL_MANUAL_DESCRIPTION_MARKER + prompt,
          rawResponse: result.rawResponse,
          operatorInstruction: "Usar descrição manual como final e gerar somente o título.",
          status: "ai_generated"
        }
      });
      await tx.productReview.update({ where: { id }, data: { status: "ai_generated" } });
      return saved;
    });
    return NextResponse.json({ ok: true, aiGenerationId: generation.id, status: "ai_generated", titleSeo: generation.titleSeo, descriptionHtml: generation.descriptionHtml });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Não foi possível salvar a descrição e gerar o título." }, { status: 500 });
  }
}
