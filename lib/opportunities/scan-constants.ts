// Constantes compartilhadas da varredura de mercado.
//
// Vivem aqui, e nao no arquivo de rota, porque o Next so aceita exports
// conhecidos (GET/POST/dynamic/...) em route.ts - exportar constante de la
// quebra o build com "does not match the required types of a Next.js Route".

/** studyType do SourcingBatch da varredura, separado do estudo de catalogo. */
export const SCAN_STUDY_TYPE = "market_scan";

/** Sobe quando o seletor da pagina de busca mudar (espelha scan-content.js). */
export const SCAN_PARSER_VERSION = 6;
