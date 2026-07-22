# Product

## Register

product

## Users

Equipe da Truth Commerce e clientes dela, em dois papéis (campo `role` no schema):
**operador leigo** — roda o fluxo completo de curadoria (importar planilha, revisar
produto, aprovar copy/imagens de IA, exportar ao ERP) sem conhecer os detalhes
técnicos; **admin** — configura times, chaves, projetos e vê custos. Contexto: trabalho
de mesa, sessões longas, muitos produtos por dia, tela cheia de dados.
(Fonte: docs/superpowers/specs/2026-07-08-redesign-ui-leigos-design.md.)

## Product Purpose

Transformar planilhas de produtos em anúncios prontos para marketplace: casa cada item
com o Mercado Livre, gera copy e 4 imagens por produto via IA, precifica e exporta para
o ERP do cliente (Bling ou Olist). Sucesso = um operador leigo completa o fluxo de
ponta a ponta sem manual e sem abrir chamado; o gargalo vira o rate limit da OpenAI,
não a UI.

## Brand Personality

Direto, operacional, confiável. Verde de marca (foguete Truth Commerce) como único
destaque; base neutra cinza/preto, moderna e sem ornamento (decisão do dono,
2026-07-22). Tipografia: Inter no trabalho, Instrument Serif só em títulos de página.

## Anti-references

- O HUD "Mission Control" anterior: neon, glow, scanlines, mono em rótulo — morto e
  policiado pelas provas em docs/rocks/proofs/.
- Paleta bege/"papel" quente — rejeitada pelo dono como "opaca" (2026-07-22).
- Dashboard SaaS genérico: grade de cards métricos com gradiente, eyebrow em toda
  seção, hero-metric.

## Design Principles

1. A ferramenta some na tarefa: o operador leigo termina o fluxo sem manual (spec de
   UI para leigos; ajuda contextual via "?" e /ajuda).
2. Verde é ação e estado, nunca decoração. Um destaque só.
3. Denso onde se trabalha (worklist, tabelas), calmo onde se decide (revisão, export).
4. Todo estado existe e fala pt-BR com a causa real (história do repo: a faixa de erro
   que citava "Harry Potter" virou mensagem com causa real).
5. Dois temas sempre; nenhuma cor fora dos tokens de app/globals.css — verificado por
   harness executável, não por convenção.

## Accessibility & Inclusion

Contraste mínimo AA 4,5:1 nos dois temas (calibrado e verificado nas provas do reskin);
foco visível via .focus-ring em todo controle; prefers-reduced-motion respeitado;
interface 100% pt-BR.
