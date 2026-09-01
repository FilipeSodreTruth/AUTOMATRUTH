// Miniatura das fotos, servida pelo otimizador de imagem do Next.
//
// As artes geradas sao PNG 1200x1200 de ~1,5 MB, e a UI mostra elas em caixas de
// 20 a 250px. A worklista (`/products`) desenha ate 5 miniaturas por produto e
// NAO pagina, entao um projeto de 300 produtos pedia ~1.500 arquivos cheios -
// ~2 GB por abertura de tela. Ver HANDOFF 2026-09-01.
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

export function imageThumb(url: string, largura: LarguraThumb, qualidade?: number): string;
export function imageThumb(url: string | null | undefined, largura: LarguraThumb, qualidade?: number): string | undefined;
export function imageThumb(url: string | null | undefined, largura: LarguraThumb, qualidade = 75) {
  if (!url) return undefined;
  // data:/blob: sao preview local (arquivo que o usuario acabou de escolher) e
  // nao passam pelo otimizador; devolve como veio.
  if (!/^https?:\/\//i.test(url)) return url;
  return `/_next/image?url=${encodeURIComponent(url)}&w=${largura}&q=${qualidade}`;
}
