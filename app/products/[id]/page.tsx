import { openPriceRequests } from "@/lib/client-price-requests";
import { ClientPriceRequest } from "@/components/pricing/ClientPriceRequest";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Chip, Panel } from "@/components/hud";
import { ensureProjectAccess } from "@/lib/project-context";
import { productStatusTone } from "@/lib/hud";
import { getSessionUser, isCliente } from "@/lib/session";
import { HelpLink } from "@/components/HelpLink";
import { MercadoLivreCandidateCard } from "@/components/MercadoLivreCandidateCard";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { submittedNote } from "@/lib/review";
import { ProductReviewNotes } from "@/components/ProductReviewNotes";
import { ProductReviewTabs } from "@/components/ProductReviewTabs";
import { ProductQueueNav } from "@/components/products/ProductQueueNav";
import { ProductStageProvider, ProductStageTabs } from "@/components/products/ProductStage";
import { ManualMlLinkPanel } from "@/components/ManualMlLinkPanel";
import { ManualDescriptionPanel } from "@/components/ManualDescriptionPanel";
import { ProductAiPanel } from "@/components/ProductAiPanel";
import { OwnImagesPanel } from "@/components/OwnImagesPanel";
import { ProductImagesSection } from "@/components/ProductImagesSection";
import { ProductSheetDataPanel } from "@/components/ProductSheetDataPanel";
import { ProductVariationsPanel } from "@/components/ProductVariationsPanel";
import { ScoreSafetyPanel } from "@/components/ScoreSafetyPanel";
import { SkipProductButton } from "@/components/SkipProductButton";
import { StatusTimeline } from "@/components/StatusTimeline";
import { SizeChartPanel } from "@/components/SizeChartPanel";
import { candidateImageUrls } from "@/lib/candidate-media";
import { fromJsonString } from "@/lib/json";
import { imageSetOf, requiredSlotsOf } from "@/lib/image-sets";
import { resolveCandidateMainLink } from "@/lib/ml-links";
import { parseSizeChart, sizeChartSkeleton } from "@/lib/size-chart";
import { productStatusLabel } from "@/lib/utils";
import { getQueueOrder } from "@/lib/product-queue";
import { prisma } from "@/lib/prisma";

export default async function ProductReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: {
      candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }] },
      decisions: { orderBy: { createdAt: "desc" } },
      aiGenerations: { orderBy: { createdAt: "desc" } },
      exports: { orderBy: { createdAt: "desc" } },
      webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 },
      images: { orderBy: { slot: "asc" } },
      reviewNotes: { where: isCliente(user) ? { id: { in: [] } } : { resolvedAt: null, ...submittedNote }, orderBy: { createdAt: "asc" } },
      project: { select: { baseOnly: true, imageSet: true, requiredPhotoCount: true, owner: { select: { clientAccountId: true } } } }
    }
  });
  if (!product) notFound();

  const barcodeFromPool = product.gtin
    ? Boolean(
        await prisma.barcodePoolCode.findFirst({
          where: { assignedProductReviewId: product.id, status: "assigned", code: product.gtin },
          select: { id: true }
        })
      )
    : false;

  const categories = product.projectId
    ? await prisma.productCategory.findMany({
        where: { projectId: product.projectId },
        select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true },
        orderBy: { name: "asc" }
      })
    : [];

  // Slots 5/6 (fotos de referencia por categoria): so pra usuario interno em
  // projeto que NAO e de conta cliente - conta cliente nao roda o robo local, que
  // e quem gera esses slots. Decidido no servidor e repassado como prop: client
  // component nunca decide papel sozinho.
  const referenceSlotsEnabled = !isCliente(user) && !product.project?.owner?.clientAccountId;
  if (product.projectId) {
    const productProject = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (productProject && !(await ensureProjectAccess(user, productProject))) notFound();
  }

  const priceRequests = product.projectId && !isCliente(user) ? await openPriceRequests([product.projectId], product.id) : [];

  // Variacoes deste produto (quando for um pai): listadas no painel da esquerda.
  const variations =
    product.relationType === "variation" || !product.sku
      ? []
      : await prisma.productReview.findMany({
          where: {
            parentSku: product.sku,
            relationType: "variation",
            ...(product.projectId ? { projectId: product.projectId } : {})
          },
          select: { id: true, sku: true, originalName: true, stock: true },
          orderBy: { createdAt: "asc" }
        });

  // Tabela de medidas (conjunto roupa): so aparece quando o conjunto do PROJETO e
  // "roupa" - imageSetOf e o unico leitor (ja devolve "padrao" pra conta cliente,
  // mesmo se o banco tiver "roupa" gravado por engano). Esqueleto sai das mesmas
  // variacoes ja carregadas acima (so produto PAI tem; variacao vem sempre vazio).
  const imageSet = imageSetOf(product.project);
  const requiredImageCount = imageSet === "moveis" ? requiredSlotsOf(imageSet).length : product.project?.requiredPhotoCount ?? 4;
  const sizeChart = parseSizeChart(product.sizeChart);
  const sizeChartSkel = sizeChartSkeleton(variations.map((v) => v.originalName));

  const latestDecision = product.decisions[0];
  const linkedCandidate = latestDecision?.candidateId ? product.candidates.find((item) => item.id === latestDecision.candidateId) : null;
  const selectedCandidate = linkedCandidate ?? product.candidates[0];
  // Navegacao prev/next: mesma regra do dashboard. Pais + simples, e as variacoes
  // SO dos pais que nao clonam ("Clonar dados do pai" = Nao), em ordem da planilha.
  // So a ORDEM da fila (id + status). Antes isto carregava a fila inteira com
  // candidatos e imagens (11,4MB / ~21s num projeto de 998) pra ler dois campos.
  const allProducts = product.projectId ? await getQueueOrder(product.projectId) : [];
  const currentIndex = allProducts.findIndex((item) => item.id === product.id);
  const pendingCount = allProducts.filter((item) => item.status === "pending_review").length;
  const isPendingProduct = ["pending_review", "reviewing"].includes(product.status);
  // Proximo pendente depois do atual (com volta ao inicio da fila).
  const pendingIds = allProducts.filter((item) => item.status === "pending_review" && item.id !== product.id).map((item) => item.id);
  const nextPendingId =
    pendingIds.find((id) => allProducts.findIndex((item) => item.id === id) > currentIndex) ?? pendingIds[0] ?? null;
  // Navegacao livre pela lista (ordem de importacao): anterior/proximo por indice.
  const prevProductId = currentIndex > 0 ? allProducts[currentIndex - 1].id : null;
  const nextProductId = currentIndex >= 0 && currentIndex < allProducts.length - 1 ? allProducts[currentIndex + 1].id : null;
  const latestResolved = fromJsonString<Record<string, unknown>>(product.webhookLogs[0]?.payload, {});
  const manualDescription = String(latestResolved.descricao_do_link_origem === "manual" ? latestResolved.descricao_do_link ?? "" : "");
  const manualLink = String(latestResolved.descricao_do_link_origem === "manual" ? latestResolved.descricao_do_link_url ?? "" : "");
  const sourceDescription = String(latestResolved.descricao_do_link ?? "").trim();
  const sourceOrigin = String(latestResolved.descricao_do_link_origem ?? "").trim();
  const sourceUrl = String(latestResolved.descricao_do_link_url ?? "").trim();
  // Ids extraidos do link da planilha + GTIN do produto, para destacar/ordenar
  // os candidatos que sao comprovadamente o mesmo item.
  const linkParse = fromJsonString<Record<string, unknown>>(product.linkParse, {});
  const linkIds = [linkParse.extracted_product_id, linkParse.extracted_item_id, linkParse.extracted_universal_product_id]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  const onlyDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
  const productGtinDigits = onlyDigits(product.gtin);
  const isStrongMatch = (item: (typeof product.candidates)[number]) =>
    item.sourceType === "produto_do_link" ||
    item.sourceType === "item_do_link" ||
    linkIds.includes(String(item.mlProductId ?? "")) ||
    linkIds.includes(String(item.mlItemId ?? "")) ||
    (productGtinDigits.length >= 8 && onlyDigits(item.gtin) === productGtinDigits);
  // Deduplica candidatos que sao o MESMO anuncio (mesmo MLB), achado por caminhos
  // diferentes (link/catalogo, GTIN, nome): mantem o vinculado, senao o de maior score.
  const candKey = (item: (typeof product.candidates)[number]) =>
    String(item.mlItemId || item.mlProductId || "").trim() || `__${item.id}`;
  const bestByKey = new Map<string, (typeof product.candidates)[number]>();
  for (const item of product.candidates) {
    const key = candKey(item);
    const current = bestByKey.get(key);
    if (!current) {
      bestByKey.set(key, item);
    } else if (current.id !== linkedCandidate?.id && (item.id === linkedCandidate?.id || (item.score ?? -1) > (current.score ?? -1))) {
      bestByKey.set(key, item);
    }
  }
  const uniqueCandidates = [...bestByKey.values()];
  // Matches fortes (link/GTIN) sobem ao topo, mantendo ordem por score (sort estavel).
  const rest = (linkedCandidate ? uniqueCandidates.filter((item) => item.id !== linkedCandidate.id) : [...uniqueCandidates])
    .sort((a, b) => (isStrongMatch(b) ? 1 : 0) - (isStrongMatch(a) ? 1 : 0));
  const orderedCandidates = linkedCandidate ? [linkedCandidate, ...rest] : rest;
  const decisionAllowsAi = ["confirmed", "partial_reference", "visual_reference", "manual_source"].includes(
    latestDecision?.decision ?? ""
  );
  // Variacao herda a fonte do PAI: pode gerar quando o pai tem anuncio/fonte confirmada.
  let inheritedCanGenerate = false;
  if (product.relationType === "variation" && product.parentSku) {
    const parent = await prisma.productReview.findFirst({
      where: { sku: product.parentSku, relationType: { not: "variation" }, ...(product.projectId ? { projectId: product.projectId } : {}) },
      include: {
        decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
      }
    });
    if (parent) {
      const parentAllows = ["confirmed", "partial_reference", "visual_reference", "manual_source"].includes(parent.decisions[0]?.decision ?? "");
      const parentSource = String(fromJsonString<Record<string, unknown>>(parent.webhookLogs[0]?.payload, {}).descricao_do_link ?? "").trim();
      inheritedCanGenerate = parentAllows || Boolean(parentSource);
    }
  }
  const canGenerate = decisionAllowsAi || Boolean(sourceDescription) || inheritedCanGenerate;
  const generateDisabledReason =
    product.relationType === "variation"
      ? "Confirme um anúncio (ou texto manual) no produto PAI antes de gerar a descrição desta variação."
      : "Confirme um anúncio ou salve um texto manual antes de gerar a descrição.";
  const latestAi = product.aiGenerations[0];
  const photoImageUrls = candidateImageUrls(linkedCandidate);

  // Referencia mostrada no modal de edicao de texto: planilha (esquerda) e dados
  // do anuncio vinculado usados pela IA - ficha tecnica + descricao (direita).
  const sheetRaw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  // Fotos proprias ("Ja tenho minhas fotos"): quando ha, a IA nao gera e o Bling usa estas.
  const ownImages = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
  // Fotos proprias de referencia da IA (gerar a partir delas, nao do anuncio).
  const aiReferenceImages = fromJsonString<string[]>(product.aiReferenceImages, []).filter((u) => typeof u === "string" && u.trim());
  const sheetFields = ([
    ["Nome", product.originalName],
    ["SKU", product.sku],
    ["GTIN", product.gtin],
    ["Marca", product.brand],
    ["Preço", product.price != null ? `R$ ${product.price}` : null],
    ["Estoque", product.stock],
    ["NCM", product.ncm],
    ["Peso líquido", sheetRaw.PesoLiquido],
    ["Peso bruto", sheetRaw.PesoBruto],
    ["Largura", sheetRaw.Largura],
    ["Altura", sheetRaw.Altura],
    ["Profundidade", sheetRaw.Profundidade],
    ["Grupo/Família", sheetRaw.Grupo]
  ] as Array<[string, unknown]>)
    .map(([label, value]) => ({ label, value: value != null && String(value).trim() !== "" ? String(value) : "" }))
    .filter((field) => field.value);
  // Descricao da planilha (coluna principal, com fallback pra DescricaoCliente
  // de imports antigos) - usada tanto no botao "Usar descricao da planilha"
  // quanto no painel "Descricao enviada" (sao a mesma fonte de verdade; um
  // produto importado do Bling so preenche a coluna principal, nunca
  // DescricaoCliente, entao o fallback e o que faz ela aparecer aqui).
  const sheetProductDescription = String(
    sheetRaw["Principais informações do produto"] ??
      sheetRaw["Principais informacoes do produto"] ??
      sheetRaw.DescricaoCliente ??
      ""
  ).trim();
  const sheetDescription = sheetProductDescription;
  const announcementAttributes = (fromJsonString<any[]>(linkedCandidate?.attributes, []) || [])
    .map((attr) => ({
      name: String(attr?.name ?? attr?.id ?? "").trim(),
      value: String(
        attr?.value_name ??
          attr?.value ??
          (Array.isArray(attr?.values) ? attr.values.map((v: any) => v?.name).filter(Boolean).join(", ") : "")
      ).trim()
    }))
    .filter((attr) => attr.name && attr.value);
  const announcementTitle = linkedCandidate ? String(linkedCandidate.title ?? linkedCandidate.name ?? "") : "";
  // A ficha tecnica do ML so vai pra IA conforme a decisao (useTechnicalMl):
  // "sim" = completa, "parcial" = primeiros 8 (contexto), senao nenhuma. Espelha lib/ai-copy.
  const technicalMode = latestDecision?.useTechnicalMl ?? "";
  const usedAnnouncementAttributes =
    technicalMode === "sim"
      ? announcementAttributes
      : technicalMode === "parcial"
        ? announcementAttributes.slice(0, 8)
        : [];

  // Secao de candidatos (anuncios), renderizada dentro da aba "Anuncio".
  // A pergunta clara da aba (ProductReviewTabs) substitui o titulo/subtitulo redundante.
  const candidatesSection = (
    <section>
      <div className="space-y-4">
        {orderedCandidates.map((candidate) => (
          <MercadoLivreCandidateCard key={candidate.id} productId={product.id} candidate={candidate} linked={candidate.id === linkedCandidate?.id} productGtin={product.gtin} linkIds={linkIds} />
        ))}
        {orderedCandidates.length === 0 && (
          <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
            Nenhum anúncio encontrado no Mercado Livre para este produto. Você pode buscar por link ou seguir só com a planilha e suas fotos.
          </Panel>
        )}
      </div>
    </section>
  );

  // Progresso do fluxo (dirige a aba inicial e os "checks" das abas).
  const hasSource = Boolean(linkedCandidate) || Boolean(sourceDescription);
  const hasDescription = Boolean(latestAi?.descriptionHtml?.trim());
  const hasImages = product.images.length > 0;
  // Aba inicial SEMPRE "anuncio" (etapa 1). O usuario quer comecar do inicio ao
  // abrir o produto, mesmo que ja tenha anuncio/descricao/fotos prontos.
  const defaultStage = "anuncio";

  // Resumo do anuncio/fonte em uso (faixa fixa acima das abas). null = sem fonte.
  const sourceSummary = hasSource ? (
    <>
      <h2 className="text-sm font-bold uppercase tracking-wide" style={{ color: "var(--ok)" }}>Anúncio em uso no cadastro</h2>
      {linkedCandidate ? (
        <div className="mt-3 flex items-center gap-3">
          <div
            className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-card border"
            style={{ borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "var(--panel)" }}
          >
            {linkedCandidate.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={linkedCandidate.imageUrl} alt="" className="h-full w-full object-contain" />
            ) : (
              <span className="text-xs" style={{ color: "var(--muted)" }}>sem foto</span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold" style={{ color: "var(--ink)" }}>{linkedCandidate.title ?? linkedCandidate.name ?? "Sem título"}</p>
            <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{candidateSourceLabel(linkedCandidate.sourceType)}</p>
            {resolveCandidateMainLink(linkedCandidate) && (
              <a className="mt-1 inline-block text-xs font-medium hover:underline" style={{ color: "var(--info)" }} href={resolveCandidateMainLink(linkedCandidate)} target="_blank" rel="noreferrer">
                Abrir anúncio
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 text-sm" style={{ color: "var(--ink)" }}>
          <p>Sem anúncio vinculado; o cadastro usa apenas a descrição da fonte.</p>
          {sourceUrl && (
            <a className="mt-1 inline-block text-xs font-medium hover:underline" style={{ color: "var(--info)" }} href={sourceUrl} target="_blank" rel="noreferrer">
              Abrir fonte
            </a>
          )}
        </div>
      )}
      <p className="mt-3 text-xs" style={{ color: "var(--ok)" }}>
        {sourceDescription
          ? `Descrição para a IA: ${descriptionOriginLabel(sourceOrigin)} (${sourceDescription.length} caracteres).`
          : "Sem descrição de fonte: a IA usará apenas dados da planilha e atributos liberados."}
      </p>
    </>
  ) : null;

  return (
    <AppShell role={user.role}>
      {/* No xl a PAGINA nao rola: ela ocupa a altura da tela e quem rola sao as
          duas colunas, cada uma por dentro (a da esquerda ja era assim). Assim o
          titulo e a barra de Anterior/Proximo ficam sempre visiveis sem precisar
          de `sticky` - a primeira tentativa foi fixar a barra e ela passou por
          cima do conteudo, com o cabecalho da coluna esquerda escondido atras
          (reclamacao do dono, 2026-09-01: "ficou sobrescrevendo as coisas").

          `h-[calc(100vh - padding do main)]` + `min-h-0` nos
          filhos: sem o min-h-0 o item flex nao aceita encolher e o overflow das
          colunas nunca dispara. A altura sai de uma conta, nao de um numero
          chutado, entao titulo de produto com 2 linhas nao quebra o layout.
          Abaixo do xl e uma coluna so e a pagina rola normal. */}
      <ProductStageProvider
        defaultStage={defaultStage}
        status={{ source: hasSource, description: hasDescription, images: hasImages }}
        baseOnly={product.project?.baseOnly ?? false}
        prevHref={prevProductId ? `/products/${prevProductId}` : null}
        nextHref={nextProductId ? `/products/${nextProductId}` : null}
        projectId={product.projectId}
        productId={product.id}
      >
      <div className="xl:flex xl:h-[calc(100vh-1rem)] xl:flex-col">
      {/* Cabecalho compacto: o topo comia altura demais e sobrava pouco pras
          colunas, que agora rolam por dentro (pedido do dono, 2026-09-01). */}
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <h1 className="font-serif text-2xl" style={{ color: "var(--ink)" }}>{product.originalName}</h1>
          <HelpLink section="revisar" />
        </div>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          SKU <code className="font-mono">{product.sku ?? "-"}</code> · Linha da planilha <code className="font-mono">{product.rowId}</code>
        </p>
      </div>
      <Panel variant="flat" className="mb-4 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          {/* Anterior/Proximo/contador/progresso agora vivem num client component:
              ele le a FILA FILTRADA que a lista gravou no navegador, entao entrar
              num produto vindo de "Falta revisar" navega SO entre os filtrados.
              Os valores calculados aqui viram o FALLBACK (link direto, busca, fila
              de outro filtro). Ver components/products/ProductQueueNav.tsx.

              <Link> e nao <a>, com `prefetch` explicito: com <a> cada produto era
              uma RECARGA COMPLETA (~1,6s medidos) e /products/[id] e rota dinamica,
              entao sem prefetch o Link custaria o mesmo. */}
          <ProductQueueNav
            projectId={product.projectId}
            productId={product.id}
            prevProductId={prevProductId}
            nextProductId={nextProductId}
            posicao={currentIndex + 1}
            total={allProducts.length}
          >
          <Chip tone={productStatusTone(product.status)}>{productStatusLabel(product.status)}</Chip>
          {/* As etapas moram AQUI, na barra do topo, e nao mais acima dos paineis:
              assim seguem visiveis com a coluna da direita rolada. O estado vem do
              ProductStageProvider, que envolve a barra e a grade. */}
          <ProductStageTabs />
          <p className="text-sm" style={{ color: "var(--muted)" }}>{pendingCount} pendente{pendingCount === 1 ? "" : "s"}</p>
          {isPendingProduct ? (
            <SkipProductButton productId={product.id} />
          ) : nextPendingId ? (
            <Link
              className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium hover:bg-[color:var(--line)]"
              style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
              href={`/products/${nextPendingId}`}
              title="Pular para o próximo produto que ainda precisa de revisão"
            >
              Próximo pendente
            </Link>
          ) : null}
          </ProductQueueNav>
        </div>
      </Panel>
      {/* Duas colunas no xl+: Detalhes tecnicos fixos a esquerda (scroll proprio) e a
          revisao (abas/anuncios) a direita — confere a planilha sem rolar a lista toda.
          No mobile empilha com as abas primeiro (o DOM poe as abas antes; a coluna
          esquerda so vira "esquerda" via col-start no xl). */}
      <div className="grid gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[420px_1fr]">
        <div className="min-w-0 space-y-4 xl:col-start-2 xl:row-start-1 xl:min-h-0 xl:overflow-auto xl:pr-1">
        {priceRequests.map(request => <ClientPriceRequest key={request.market} request={request}
          projectId={request.projectId} productId={product.id}/>)}
        {product.projectId && !isCliente(user) && <ProductReviewNotes projectId={product.projectId} notes={product.reviewNotes.map((n) => ({
          id: n.id, productId: product.id, origin: n.origin, target: n.target, photoUrl: n.photoUrl, text: n.text,
          author: n.author, createdAt: n.createdAt.toISOString(), resolved: false
        }))} />}
        <ProductReviewTabs
          summary={sourceSummary}
          question={{
            anuncio: "Este é o anúncio certo do Mercado Livre?",
            descricao: "O texto está bom?",
            imagens: `Aprove as ${requiredImageCount} fotos do produto.`
          }}
          baseOnly={product.project?.baseOnly ?? false}
          anuncio={
            <>
              {candidatesSection}
              <ManualMlLinkPanel productId={product.id} initialLink={manualLink} />
            </>
          }
          descricao={
            <>
              {!linkedCandidate && (
                <OwnImagesPanel
                  productId={product.id}
                  endpoint="ai-reference-images"
                  defaultOpen
                  initial={aiReferenceImages}
                  title="Fotos de referência (descrição + imagens)"
                  description={
                    <>
                      Sem anúncio do ML vinculado. Suba ou cole o link de <strong>uma ou mais fotos</strong> do produto. Elas são <strong>referência pra IA</strong>:
                      a IA <strong>olha</strong> pra escrever a descrição e <strong>gera as 4 imagens a partir delas</strong>. <strong>NÃO vão pro Bling</strong> — as fotos
                      finais são as geradas/aprovadas na aba Imagens.
                    </>
                  }
                  reorderHint={
                    <>
                      <strong>Arraste</strong> para ordenar. A <strong>1ª</strong> é a referência principal que a IA usa.
                    </>
                  }
                />
              )}
              <ProductAiPanel
                productId={product.id}
                canGenerate={canGenerate}
                disabledReason={generateDisabledReason}
                initialTitleSeo={latestAi?.titleSeo ?? ""}
                initialDescriptionHtml={latestAi?.descriptionHtml ?? ""}
                initialStatus={product.status}
                initialSpecWarning={latestAi?.specWarning ?? null}
                sheetFields={sheetFields}
                sheetDescription={sheetDescription}
                announcementTitle={announcementTitle}
                announcementAttributes={usedAnnouncementAttributes}
                announcementDescription={sourceDescription}
                technicalMode={technicalMode}
              />
              <ManualDescriptionPanel productId={product.id} sheetDescription={sheetProductDescription} initialDescription={manualDescription} initialLink={manualLink} />
            </>
          }
          imagens={
            !product.project?.baseOnly ? (
              <>
                <ProductImagesSection
                  productId={product.id}
                  productName={product.originalName}
                  requiredPhotoCount={requiredImageCount}
                  imageSet={imageSet}
                  referenceSlotsEnabled={referenceSlotsEnabled && imageSet !== "moveis"}
                  showReference={false}
                  referenceInitialUrl={product.manualPhotoUrl}
                  referencePhotos={photoImageUrls}
                  referenceSelected={fromJsonString<string[]>(product.referencePhotoUrls, [])}
                  hasGallery={Boolean(linkedCandidate || product.manualPhotoUrl || product.images.length > 0 || aiReferenceImages.length > 0)}
                  galleryImages={product.images.map((image) => ({
                    slot: image.slot,
                    label: image.label,
                    status: image.status,
                    publicUrl: image.publicUrl,
                    updatedAt: image.updatedAt.toISOString(),
                    fidelityWarning: image.fidelityWarning,
                    ideaBrief: image.ideaBrief
                  }))}
                  categories={categories}
                  currentCategoryId={product.categoryId}
                  manualReferenceMode={product.manualReferenceMode}
                  manualReferencePhoto1Url={product.manualReferencePhoto1Url}
                  manualReferencePhoto2Url={product.manualReferencePhoto2Url}
                  ownInitial={ownImages}
                  useOwnInitial={product.useOwnImages}
                  imageGenApproved={product.imageGenApproved}
                  aiReferenceSource={product.aiReferenceSource}
                  aiReferenceInitial={aiReferenceImages}
                  imageGenError={product.imageGenError}
                  plainPrintMode={product.plainPrintMode}
                  sensitiveSceneLevel={product.sensitiveSceneLevel}
                  readyForImages={(Boolean(linkedCandidate) || Boolean(product.manualPhotoUrl) || aiReferenceImages.length > 0) && hasDescription}
                />
                {imageSet === "roupa" && (
                  <SizeChartPanel
                    productId={product.id}
                    isVariation={product.relationType === "variation"}
                    initialChart={sizeChart}
                    initialSkeleton={sizeChartSkel}
                  />
                )}
              </>
            ) : null
          }
        />
        </div>
        <div className="xl:col-start-1 xl:row-start-1 xl:min-h-0 xl:overflow-auto xl:pr-1">
          <CollapsibleSection title="Detalhes técnicos" defaultOpen>
            <ProductSheetDataPanel product={product} isCliente={isCliente(user)} barcodeFromPool={barcodeFromPool} />
            <ProductVariationsPanel variations={variations} />
            <ScoreSafetyPanel product={product} candidate={selectedCandidate} />
            <StatusTimeline decisions={product.decisions} ai={product.aiGenerations} exports={product.exports} bare />
          </CollapsibleSection>
        </div>
      </div>
      </div>
      </ProductStageProvider>
    </AppShell>
  );
}

function candidateSourceLabel(sourceType: string) {
  const labels: Record<string, string> = {
    extension: "Capturado pela extensão Chrome",
    extension_search: "Resultado da busca pela extensão",
    produto_do_link: "Link da planilha (produto de catálogo)",
    item_do_link: "Link da planilha (anúncio)",
    busca_produto_por_gtin: "Catálogo via GTIN",
    busca_produto_por_nome: "Catálogo via nome"
  };
  return labels[sourceType] ?? sourceType;
}

function descriptionOriginLabel(origin: string) {
  if (origin === "manual") return "colada manualmente";
  if (origin === "extension") return "capturada do anúncio pela extensão";
  if (origin === "ml_api") return "obtida via API do Mercado Livre";
  return "extraída do link da planilha";
}

export const dynamic = "force-dynamic";
