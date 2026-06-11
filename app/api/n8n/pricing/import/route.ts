import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const payload = await request.json();
  const record = await prisma.pricingAnalysis.create({
    data: {
      query: payload.query ?? payload.consulta ?? payload.nome ?? "Consulta sem nome",
      summary: toJsonString(payload.summary ?? payload.resumo ?? null),
      competitors: toJsonString(payload.competitors ?? payload.concorrentes ?? payload.items ?? []) ?? "[]"
    }
  });
  return NextResponse.json({ ok: true, pricingAnalysisId: record.id });
}
