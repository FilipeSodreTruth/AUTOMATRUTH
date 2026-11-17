"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Image as ImageIcon, Link2, Loader2, Pause, Sparkles, Upload, Wand2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { OwnImagesPanel } from "@/components/OwnImagesPanel";
import { ProductImagesPanel, type ProductImageItem } from "@/components/ProductImagesPanel";
import { ProductReferencePhotoPanel } from "@/components/ProductReferencePhotoPanel";
import { ReferencePhotoPicker } from "@/components/ReferencePhotoPicker";
import { Button } from "@/components/ui";
import { explicarImageGenError } from "@/lib/image-error-humano";
import { imageThumb } from "@/lib/image-thumb";
import { requiredSlotsOf, type ImageSetId } from "@/lib/image-sets";

// Uma seção só para as imagens, com TOGGLE entre "Gerar com IA" e "Já tenho
// minhas fotos" — em vez de empilhar os dois painéis. Mostra só o modo ativo.
// No modo IA, a geração só começa depois que o usuário CONFIRMA as fotos de
// referência (portão imageGenApproved) — assim o robô não gera antes da escolha.
export function ProductImagesSection({
  productId,
  productName,
  requiredPhotoCount = 4,
  imageSet = "padrao",
  referenceSlotsEnabled = false,
  showReference,
  referenceInitialUrl,
  referencePhotos,
  referenceSelected,
  hasGallery,
  galleryImages,
  categories,
  currentCategoryId,
  manualReferenceMode,
  manualReferencePhoto1Url,
  manualReferencePhoto2Url,
  ownInitial,
  useOwnInitial,
  imageGenApproved,
  readyForImages,
  aiReferenceSource,
  aiReferenceInitial,
  imageGenError,
  plainPrintMode,
  sensitiveSceneLevel
}: {
  productId: string;
  productName: string;
  requiredPhotoCount?: number;
  imageSet?: ImageSetId;
  referenceSlotsEnabled?: boolean;
  showReference: boolean;
  referenceInitialUrl: string | null;
  referencePhotos: string[];
  referenceSelected: string[];
  hasGallery: boolean;
  galleryImages: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
  manualReferenceMode: boolean;
  manualReferencePhoto1Url: string | null;
  manualReferencePhoto2Url: string | null;
  ownInitial: string[];
  useOwnInitial: boolean;
  imageGenApproved: boolean;
  readyForImages: boolean;
  aiReferenceSource: string | null;
  aiReferenceInitial: string[];
  imageGenError: string | null;
  plainPrintMode: boolean;
  sensitiveSceneLevel: number;
}) {
  const requiredCount = requiredSlotsOf(imageSet).length;
  const router = useRouter();
  const [mode, setMode] = useState<"ia" | "own">(useOwnInitial || ownInitial.length > 0 ? "own" : "ia");
  const [approved, setApproved] = useState(imageGenApproved);
  const [busy, setBusy] = useState(false);
  // Fonte de referencia da IA: "announcement" (fotos do anuncio) ou "own" (minhas fotos).
  const [refSource, setRefSource] = useState<"announcement" | "own">(aiReferenceSource === "own" ? "own" : "announcement");
  // Modo "sem estampa": peca de marca licenciada que a IA se recusa a desenhar.
  const [semEstampa, setSemEstampa] = useState(plainPrintMode);

  // Ligar/desligar na mao. O worker e o robo tambem ligam sozinhos no primeiro
  // bloqueio de politica - aqui o operador antecipa num produto que ele JA sabe
  // que e licenciado, sem gastar uma geracao recusada.
  function toggleSemEstampa(next: boolean) {
    setSemEstampa(next); // otimista
    fetch(`/api/products/${productId}/plain-print`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plainPrintMode: next })
    })
      .then(() => router.refresh())
      .catch(() => setSemEstampa(!next));
  }

  function chooseRefSource(next: "announcement" | "own") {
    setRefSource(next);
    fetch(`/api/products/${productId}/ai-reference-images`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: next })
    })
      .then(() => router.refresh())
      .catch(() => {});
  }

  // Salva o modo no produto, para o robo pular (ou voltar a gerar) na hora.
  function choose(next: "ia" | "own") {
    setMode(next);
    fetch(`/api/products/${productId}/image-mode`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ useOwnImages: next === "own" })
    }).catch(() => {});
  }

  async function setApproval(next: boolean) {
    setBusy(true);
    setApproved(next); // otimista
    try {
      await fetch(`/api/products/${productId}/image-approval`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approved: next })
      });
    } catch {
      setApproved(!next); // reverte em erro
    } finally {
      setBusy(false);
    }
  }

  // Causa + acao em linguagem de leigo (o texto cru da OpenAI fica embaixo).
  const erroExplicado = explicarImageGenError(imageGenError);

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-full border p-1" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
        <Toggle active={mode === "ia"} onClick={() => choose("ia")} icon={<Sparkles size={15} />} label="Gerar com IA" />
        <Toggle active={mode === "own"} onClick={() => choose("own")} icon={<Upload size={15} />} label="Já tenho minhas fotos" />
      </div>
      {mode === "own" && (
        <p className="-mt-1 text-xs" style={{ color: "var(--ok)" }}>Modo ativo: o robô não vai gerar imagens por IA para este produto.</p>
      )}

      {mode === "ia" ? (
        <>
          {erroExplicado && (
            <div
              className="rounded-card border px-4 py-3 text-sm"
              style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 10%, transparent)", color: "var(--danger)" }}
            >
              <p className="font-semibold">A IA não conseguiu gerar as imagens deste produto.</p>
              <p className="mt-1">{erroExplicado.causa}</p>
              <p className="mt-1.5 font-medium">{erroExplicado.oQueFazer}</p>
              {/* Texto tecnico cru: guarda o request ID que o suporte da OpenAI pede. */}
              <p className="mt-2 text-xs opacity-70">{imageGenError}</p>
            </div>
          )}

          {/* Escada de conteudo sensivel (camisola/moda intima): so informa em que
              degrau o produto esta. Nao e botao - quem sobe e o worker/robo, e
              "Liberar geracao" zera. Sem isto o operador ve a foto sair sem a
              modelo e nao entende por que. */}
          {sensitiveSceneLevel > 0 && (
            <div
              className="rounded-card border px-4 py-3 text-sm"
              style={{ borderColor: "color-mix(in srgb, var(--info) 40%, transparent)", background: "color-mix(in srgb, var(--info) 10%, transparent)" }}
            >
              <p className="font-semibold" style={{ color: "var(--info)" }}>
                A IA recusou este produto por conteúdo sensível — as fotos foram ajustadas.
              </p>
              <p className="mt-1" style={{ color: "var(--muted)" }}>
                {sensitiveSceneLevel === 1
                  ? "As fotos estão sendo geradas com cena neutra: a modelo continua, mas sem cama, sem pose deitada e sem enquadramento fechado no corpo."
                  : sensitiveSceneLevel === 2
                    ? "As fotos estão sendo geradas com OUTRA modelo — outra pessoa, não a das suas fotos. A peça continua idêntica: modelagem, cor, estampa e caimento."
                    : "As fotos estão sendo geradas com a peça sozinha, em manequim invisível, sem modelo — foi o único jeito de a IA aceitar gerar."}
              </p>
              <p className="mt-1.5 text-xs" style={{ color: "var(--muted)" }}>
                Trocou a foto de referência? Use &quot;Liberar geração&quot; para começar de novo do jeito normal.
              </p>
            </div>
          )}

          {/* Modo "sem estampa": produto de marca licenciada (Minnie, Snoopy,
              Simpsons). A IA recusa desenhar a estampa, entao a peca sai lisa e
              o operador compoe a arte real por cima. */}
          <div
            className="rounded-card border px-4 py-3 text-sm"
            style={{
              borderColor: semEstampa ? "color-mix(in srgb, var(--warn) 45%, transparent)" : "var(--line)",
              background: semEstampa ? "color-mix(in srgb, var(--warn) 10%, transparent)" : "transparent"
            }}
          >
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={semEstampa}
                onChange={(e) => toggleSemEstampa(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="font-semibold" style={{ color: semEstampa ? "var(--warn)" : "var(--ink)" }}>
                  Gerar sem a estampa (produto de marca licenciada)
                </span>
                <span className="mt-1 block text-xs" style={{ color: "var(--muted)" }}>
                  {semEstampa
                    ? "As fotos saem com a peça lisa, sem a estampa. Modelagem, cor e recortes continuam iguais aos do produto real — coloque a arte da estampa por cima no Canva antes de exportar, ou publique avisando que as fotos são ilustrativas."
                    : "Ligue quando a peça tiver personagem de marca (Minnie, Snoopy, Simpsons). A IA se recusa a desenhar essas estampas e o produto fica sem foto nenhuma; com o modo ligado ela gera a mesma peça com a área da estampa lisa."}
                </span>
              </span>
            </label>
          </div>

          {/* Fonte de referencia pra IA: fotos do anuncio OU minhas fotos. */}
          <div>
            <p className="mb-1.5 text-xs font-medium" style={{ color: "var(--muted)" }}>Referência para a IA gerar:</p>
            <div className="inline-flex rounded-full border p-1" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
              <Toggle active={refSource === "announcement"} onClick={() => chooseRefSource("announcement")} icon={<Link2 size={15} />} label="Do anúncio" />
              <Toggle active={refSource === "own"} onClick={() => chooseRefSource("own")} icon={<ImageIcon size={15} />} label="Minhas fotos" />
            </div>
          </div>

          {refSource === "own" ? (
            <OwnImagesPanel
              productId={productId}
              endpoint="ai-reference-images"
              embedded
              initial={aiReferenceInitial}
              title="Minhas fotos de referência"
              description={<>Suba fotos do produto para a <strong>IA gerar a partir delas</strong> (em vez do anúncio). A IA cria as {requiredCount} imagens; revise antes de aprovar.</>}
            />
          ) : (
            <>
              {showReference ? (
                <ProductReferencePhotoPanel productId={productId} initialUrl={referenceInitialUrl} />
              ) : referenceInitialUrl ? (
                // Foto definida na aba Descricao - mostra aqui (so leitura) pra confirmar
                // que e a referencia da geracao. Trocar so na aba Descricao (1 foto so).
                <div className="flex items-center gap-3 rounded-card border p-3" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 25%, transparent)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imageThumb(referenceInitialUrl, 128)} alt="referência" className="h-16 w-16 rounded-control border object-contain" style={{ borderColor: "var(--line)" }} />
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    Foto definida na aba <strong>Descrição</strong>. A IA vai gerar as {requiredCount} imagens a partir dela. Para trocar, volte na aba Descrição.
                  </p>
                </div>
              ) : null}
              {referencePhotos.length > 1 && (
                <ReferencePhotoPicker productId={productId} photos={referencePhotos} initialSelected={referenceSelected} />
              )}
            </>
          )}

          {/* Portão: confirmar as fotos antes de o robô começar a gerar. */}
          {!readyForImages ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              Vincule um anúncio (ou defina a foto de referência) e gere a descrição para liberar a geração das imagens.
            </p>
          ) : !approved ? (
            <Panel
              variant="flat"
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              style={{ borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "color-mix(in srgb, var(--ok) 8%, var(--panel))" }}
            >
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Pronto para gerar as imagens</p>
                <p className="mt-0.5 text-sm" style={{ color: "var(--muted)" }}>
                  Escolha acima quais fotos a IA usa de referência. O robô só começa a gerar depois que você confirmar.
                </p>
              </div>
              <Button className="shrink-0" onClick={() => setApproval(true)} disabled={busy}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} Confirmar e gerar imagens
              </Button>
            </Panel>
          ) : (
            <div
              className="flex items-center justify-between gap-3 rounded-card border px-4 py-2.5"
              style={{ borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }}
            >
              <p className="text-sm font-medium" style={{ color: "var(--ok)" }}>
                Geração liberada — o robô gera as {requiredCount} imagens na próxima rodada.
              </p>
              <button
                type="button"
                onClick={() => setApproval(false)}
                disabled={busy}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium hover:opacity-80"
                style={{ color: "var(--muted)" }}
                title="Pausar a geração (o robô para de pegar este produto)"
              >
                <Pause size={13} /> Pausar
              </button>
            </div>
          )}

          {/* Galeria: só aparece depois de liberar (ou se já houver imagens). */}
          {hasGallery && (approved || galleryImages.length > 0) && (
            <ProductImagesPanel
              productId={productId}
              productName={productName}
              requiredPhotoCount={requiredPhotoCount}
              imageSet={imageSet}
              images={galleryImages}
              categories={categories}
              currentCategoryId={currentCategoryId}
              referenceSlotsEnabled={referenceSlotsEnabled}
              manualReferenceMode={manualReferenceMode}
              manualReferencePhoto1Url={manualReferencePhoto1Url}
              manualReferencePhoto2Url={manualReferencePhoto2Url}
            />
          )}
        </>
      ) : (
        <OwnImagesPanel productId={productId} initial={ownInitial} embedded />
      )}
    </div>
  );
}

function Toggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors"
      style={active ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
    >
      {icon} {label}
    </button>
  );
}
