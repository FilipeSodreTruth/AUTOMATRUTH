import { NextResponse } from "next/server";
import { listBlingSalesChannels } from "@/lib/bling-product-stores";
import { ensureProjectAccess } from "@/lib/project-context";
import {
  isBlingPricePushLeaseActive
} from "@/lib/bling-price-lease";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

const MARKETPLACES = new Set(["mercado_livre", "shopee", "tiktok"]);
const SHOPEE_SELLER_TYPES = new Set(["cnpj", "cpf_under_450", "cpf_over_450"]);

class MarketplaceConfigBusyError extends Error {}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; marketplace: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id, marketplace } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id },
    select: { id: true, ownerId: true }
  });
  if (!project) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  if (!(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
  }
  if (!MARKETPLACES.has(marketplace)) {
    return NextResponse.json({ ok: false, error: "Marketplace invalido." }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const blingStoreId = String(body?.blingStoreId ?? "").trim();
  if (!blingStoreId) {
    return NextResponse.json({ ok: false, error: "Canal do Bling obrigatorio." }, { status: 400 });
  }

  const requestedSellerType = String(body?.sellerType ?? "cnpj").trim();
  if (marketplace === "shopee" && !SHOPEE_SELLER_TYPES.has(requestedSellerType)) {
    return NextResponse.json({ ok: false, error: "Tipo de vendedor invalido." }, { status: 400 });
  }

  let channels;
  try {
    channels = await listBlingSalesChannels(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao listar lojas do Bling.";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
  const channel = channels.find((candidate) => candidate.id === blingStoreId);
  if (!channel) {
    return NextResponse.json({ ok: false, error: "Canal do Bling invalido ou inativo." }, { status: 400 });
  }

  const sellerType = marketplace === "shopee" ? requestedSellerType : null;
  const data = {
    blingStoreId: channel.id,
    blingStoreName: channel.descricao,
    sellerType
  };
  try {
    const config = await prisma.$transaction(async (database) => {
      for (;;) {
        const processingBatch = await database.blingPricePushBatch.findFirst({
          where: {
            projectId: id,
            marketplace,
            status: "processing"
          },
          select: { id: true, updatedAt: true }
        });
        if (!processingBatch) break;
        const staleObservedAt = new Date();
        if (
          isBlingPricePushLeaseActive(
            processingBatch.updatedAt,
            staleObservedAt
          )
        ) {
          throw new MarketplaceConfigBusyError(
            "Há um envio de preços em processamento para este canal."
          );
        }
        const recovered = await database.blingPricePushBatch.updateMany({
          where: {
            id: processingBatch.id,
            status: "processing",
            updatedAt: processingBatch.updatedAt
          },
          data: {
            status: "failed",
            confirmedAt: staleObservedAt
          }
        });
        if (recovered.count !== 1) {
          throw new MarketplaceConfigBusyError(
            "O envio de preços voltou a progredir. Tente novamente."
          );
        }
      }
      const where = {
        projectId_marketplace: { projectId: id, marketplace }
      };
      const previous = await database.projectMarketplaceConfig.findUnique({
        where,
        select: {
          blingStoreId: true,
          sellerType: true
        }
      });
      const saved = await database.projectMarketplaceConfig.upsert({
        where,
        create: { projectId: id, marketplace, ...data },
        update: data
      });
      if (
        !previous ||
        previous.blingStoreId !== data.blingStoreId ||
        previous.sellerType !== data.sellerType
      ) {
        await database.marketplacePriceApproval.updateMany({
          where: {
            projectId: id,
            marketplace,
            status: "approved"
          },
          data: {
            status: "stale",
            invalidatedAt: new Date()
          }
        });
      }
      return saved;
    }, { isolationLevel: "Serializable" });

    return NextResponse.json({ ok: true, config });
  } catch (error) {
    if (error instanceof MarketplaceConfigBusyError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 409 }
      );
    }
    if (isSerializableConflict(error)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Os dados mudaram durante a configuração. Tente novamente."
        },
        { status: 409 }
      );
    }
    throw error;
  }
}

function isSerializableConflict(
  error: unknown
): error is { code: "P2034" } {
  return Boolean(
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2034"
  );
}
