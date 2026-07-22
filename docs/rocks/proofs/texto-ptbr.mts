// Prova permanente — texto visivel em pt-BR sem acento e proibido.
// Varre texto de no JSX (>...<) e props title/placeholder/aria-label/alt em
// app/ e components/. Identificadores, rotas e classes ficam de fora por
// construcao (nao sao texto de no). Roda: npx tsx docs/rocks/proofs/texto-ptbr.mts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) yield* walk(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}

// Palavras de alto sinal que NUNCA aparecem sem acento em texto visivel correto.
const SEM_ACENTO =
  /\b(precificacao|decisao|decisoes|revisao|revisoes|exportacao|importacao|configuracao|configuracoes|variacao|variacoes|descricao|descricoes|edicao|edicoes|titulo|titulos|preco|precos|proximo|proxima|nao|voce|estao|serao|automatica|automatico|historico|numero|codigo|botao|acao|acoes|atencao|conexao|conexoes|padrao|pagina|paginas|analise|analises|relatorio|relatorios|usuario|usuarios|necessario|obrigatorio|disponivel|indisponivel|invalido|ultima|ultimo|catalogo|catalogos|mao)\b/i;

const fails: string[] = [];
for (const dir of ["app", "components"]) {
  for (const file of walk(dir)) {
    const src = readFileSync(file, "utf8");
    const checar = (texto: string, idx: number, origem: string) => {
      // Fragmento de codigo capturado entre operadores > e < (comentarios sem
      // acento sao convencao do repo, nao texto visivel) — fora da regra.
      if (/\/\/|;|===|=>|\bconst\b|\breturn\b/.test(texto)) return;
      const m = texto.match(SEM_ACENTO);
      if (!m) return;
      const linha = src.slice(0, idx).split("\n").length;
      fails.push(`${file}:${linha}: ${origem} sem acento ("${m[0]}") -> ${texto.trim().slice(0, 70)}`);
    };
    // Texto de no JSX: entre > e <, sem chaves (expressoes ficam de fora).
    for (const m of src.matchAll(/>([^<>{}]+)</g)) checar(m[1], m.index ?? 0, "texto");
    // Props de texto visivel/anunciavel.
    for (const m of src.matchAll(/(?:title|placeholder|aria-label|alt|label)=\{?["'`]([^"'`]+)["'`]/g)) checar(m[1], m.index ?? 0, "prop");
  }
}

if (fails.length) {
  console.error(`TEXTO-PTBR NOT DONE — ${fails.length} ocorrencia(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("TEXTO-PTBR prova verde.");
