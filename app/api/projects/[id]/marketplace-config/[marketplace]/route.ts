import { NextResponse } from "next/server";
import { listBlingSalesChannels } from "@/lib/bling-product-stores";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

const MARKETPLACES = new Set(["mercado_livre", "shopee"]);
const SHOPEE_SELLER_TYPES = new Set(["cnpj", "cpf_under_450", "cpf_over_450"]);

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; marketplace: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  }

  const { id, marketplace } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id },
    select: { id: true, ownerId: true }
  });
  if (!project) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  if (!canAccessProject(user, project)) {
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
  const config = await prisma.projectMarketplaceConfig.upsert({
    where: { projectId_marketplace: { projectId: id, marketplace } },
    create: { projectId: id, marketplace, ...data },
    update: data
  });

  return NextResponse.json({ ok: true, config });
}
