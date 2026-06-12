import { meliFetch } from "@/lib/meli-client";
import { buildItemUrl, buildProductUrl } from "@/lib/ml-links";

type CandidateLike = {
  mlItemId?: string | null;
  mlProductId?: string | null;
  permalink?: string | null;
};

const MIN_DESCRIPTION_LENGTH = 40;

// Busca a descricao de um candidato vinculado via API ML, tentando na ordem:
// 1. descricao do proprio anuncio (mlItemId);
// 2. descricao curta do produto de catalogo (mlProductId);
// 3. descricao do anuncio vencedor do catalogo.
export async function fetchCandidateDescription(candidate: CandidateLike) {
  if (candidate.mlItemId) {
    const item = await meliFetch(`/items/${candidate.mlItemId}/description`);
    const text = plainText(item.body);
    if (item.ok && text.length >= MIN_DESCRIPTION_LENGTH) {
      return { description: text, url: candidate.permalink || buildItemUrl(candidate.mlItemId) };
    }
  }

  if (candidate.mlProductId) {
    const product = await meliFetch(`/products/${candidate.mlProductId}`);
    const short = String((product.body as any)?.short_description?.content ?? "").trim();
    if (product.ok && short.length >= MIN_DESCRIPTION_LENGTH) {
      return { description: short, url: candidate.permalink || buildProductUrl(candidate.mlProductId) };
    }

    const items = await meliFetch(`/products/${candidate.mlProductId}/items`);
    const winner = (items.body as any)?.results?.[0];
    if (items.ok && winner?.item_id) {
      const winnerDescription = await meliFetch(`/items/${winner.item_id}/description`);
      const text = plainText(winnerDescription.body);
      if (winnerDescription.ok && text.length >= MIN_DESCRIPTION_LENGTH) {
        return {
          description: text,
          url: String(winner.permalink || "") || buildItemUrl(String(winner.item_id))
        };
      }
    }
  }

  return null;
}

function plainText(body: any) {
  return String(body?.plain_text ?? body?.text ?? "").trim();
}
