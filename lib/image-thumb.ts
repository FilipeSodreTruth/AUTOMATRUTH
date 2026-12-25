// Miniatura das fotos, servida pelo otimizador de imagem do Next.
//
// As artes geradas sao PNG 1200x1200 de ~1,5 MB, e a UI mostra elas em caixas de
// 20 a 250px. A worklista (`/products`) desenha ate 5 miniaturas por produto e
// NAO pagina, entao um projeto de 300 produtos pedia ~1.500 arquivos cheios -
// ~2 GB por abertura de tela.
//
// Nao trocar pelo /render/image do Supabase: cobra por imagem de origem e o dono
// ja vetou por custo.
//
// `/_next/image` redimensiona no servidor (1,5 MB -> ~10 KB) e responde com
// cache longo. O arquivo no Storage NAO e tocado: o lightbox, o link de "abrir
// em nova aba" e o export pro ERP continuam lendo o original em tamanho cheio
// (lib/erp-export-shared.ts). Miniatura e para VER na lista; a revisao da foto
// acontece no lightbox, que carrega o original.
//
// A largura precisa estar em `images.imageSizes`/`deviceSizes` do Next, senao a
// rota devolve 400 - por isso o tipo e fechado nos valores padrao.
export type LarguraThumb = 16 | 32 | 48 | 64 | 96 | 128 | 256 | 384 | 640 | 750 | 828 | 1080 | 1200;

function parsedHttpUrl(value: string): URL | null {
  try {
    // Base sintetica so pra aceitar caminho relativo ("/_next/image?...") na
    // mesma classificacao; host inexistente de proposito, nada e buscado aqui.
    const parsed = new URL(value, "http://local.invalid");
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

// Fontes que sabidamente NAO sao foto: pagina de anuncio do ML (o servidor
// devolve 403 pro otimizador), URL temporaria assinada do Bling (expira) e a
// propria rota do otimizador (proxy aninhado). O CDN de imagem do ML
// (mlstatic.com) NAO entra aqui - aquilo e foto de verdade.
function isRejectedImageSource(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (parsed.pathname === "/_next/image") return true;
  if (host === "orgbling.s3.amazonaws.com") return true;
  return host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
    host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
}

export function imageThumb(url: string, largura: LarguraThumb, qualidade?: number): string | undefined;
export function imageThumb(url: string | null | undefined, largura: LarguraThumb, qualidade?: number): string | undefined;
export function imageThumb(url: string | null | undefined, largura: LarguraThumb, qualidade = 75) {
  const value = String(url ?? "").trim();
  if (!value) return undefined;
  // data:/blob: sao preview local (arquivo que o usuario acabou de escolher) e
  // nao passam pelo otimizador; devolve como veio.
  const parsed = parsedHttpUrl(value);
  if (!parsed) return value;
  if (isRejectedImageSource(parsed)) return undefined;
  // So o que esta no NOSSO Storage passa pelo otimizador: e arquivo permanente,
  // grande e nosso. Qualquer outro host externo valido vai direto pro browser -
  // nao vale gastar download e CPU do servidor com foto de terceiro.
  if (!parsed.pathname.includes("/storage/v1/object/public/")) return value;
  return `/_next/image?url=${encodeURIComponent(value)}&w=${largura}&q=${qualidade}`;
}
