import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
}

// Historico de preco por produto rastreado: agrega os snapshots de concorrentes
// por DIA (min / mediana / nº de anuncios), pra mostrar a tendencia.
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const tracked = await prisma.trackedProduct.findMany({
    orderBy: { lastVerifiedAt: "desc" },
    take: 60,
    include: { snapshots: { orderBy: { capturedAt: "asc" }, select: { price: true, capturedAt: true } } }
  });

  const products = tracked
    .map((item) => {
      const byDay = new Map<string, number[]>();
      for (const snap of item.snapshots) {
        const day = snap.capturedAt.toISOString().slice(0, 10);
        byDay.set(day, [...(byDay.get(day) ?? []), snap.price]);
      }
      const points = [...byDay.entries()].map(([day, prices]) => ({
        day,
        min: Math.min(...prices),
        median: median(prices),
        count: prices.length
      }));
      const last = points[points.length - 1] ?? null;
      const first = points[0] ?? null;
      const changePct =
        first?.median && last?.median && first.median > 0
          ? Number((((last.median - first.median) / first.median) * 100).toFixed(1))
          : null;
      return {
        id: item.id,
        name: item.productName || item.key,
        sku: item.sku,
        catalogProductId: item.catalogProductId,
        lastVerifiedAt: item.lastVerifiedAt?.toISOString() ?? null,
        captures: points.length,
        points,
        latestMedian: last?.median ?? null,
        changePct
      };
    })
    .filter((item) => item.captures > 0);

  return NextResponse.json({ ok: true, products });
}
