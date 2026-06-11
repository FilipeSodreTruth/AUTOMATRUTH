import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const payload = await request.json();
  const record = await prisma.rankingResult.create({
    data: {
      niche: payload.nicho ?? payload.niche ?? "Sem nicho",
      results: toJsonString(payload.results ?? payload.produtos ?? payload.items ?? []) ?? "[]"
    }
  });
  return NextResponse.json({ ok: true, rankingResultId: record.id });
}
