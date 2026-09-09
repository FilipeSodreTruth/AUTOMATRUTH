# Validação de URLs de imagem no Next.js

## Contexto

O ambiente de produção registra respostas 403 e `TimeoutError code: 23` no
otimizador `/_next/image`. Os exemplos observados incluem:

- páginas HTML do Mercado Livre gravadas como se fossem fotos;
- URL temporária assinada do Bling já expirada;
- URL absoluta do próprio `/_next/image` recebida novamente pelo otimizador.

As rotas que aceitam uma foto por URL tentam baixar e re-hospedar o arquivo no
Storage. Quando isso falha, alguns caminhos persistem a URL original. Mais tarde,
`imageThumb()` envia esse valor ao otimizador do Next sem saber se ele ainda é uma
imagem pública válida. O resultado é erro 403, proxy aninhado e trabalho inútil no
servidor. Sob carga, esse trabalho se soma ao problema já documentado de timeout do
otimizador.

## Objetivo

Não persistir novas URLs que o servidor não conseguiu validar como imagem e impedir
que dados legados inválidos sejam enviados ao otimizador do Next. A interface deve
dar uma mensagem clara ao operador quando o link fornecido for uma página, estiver
privado, expirado ou indisponível.

## Solução

### Escrita de dados

Os fluxos de foto por URL devem somente persistir uma URL depois que
`fetchImageBytes()` confirmar resposta HTTP bem-sucedida, `content-type: image/*` e
tamanho permitido, e depois que o upload para o Storage terminar. O fallback que
grava o link cru será removido dos fluxos em escopo.

Quando a validação falhar, a API responderá `400` com uma mensagem em português
explicando que o endereço precisa apontar diretamente para uma imagem pública. Isso
inclui links de página de produto e links assinados expirados.

Escopo de escrita:

- foto de referência manual;
- fotos manuais dos slots 1 e 2;
- minhas fotos por URL;
- fotos próprias usadas como referência da IA.

As rotas de fotos extras e referências de categoria já rejeitam download inválido
e permanecerão inalteradas.

Uploads de arquivo continuam inalterados.

### Renderização defensiva

`imageThumb()` terá uma classificação explícita:

1. `data:`, `blob:` e caminhos locais continuam sem otimização adicional;
2. URLs que já apontam para `/_next/image` não serão embrulhadas novamente;
3. URLs HTTP(S) reconhecidas como páginas do Mercado Livre ou como links temporários
   do Bling não serão enviadas ao otimizador;
4. imagens persistentes do Storage continuam usando `/_next/image` normalmente;
5. outras URLs HTTP(S), cuja validade não pode ser provada apenas pelo texto, serão
   exibidas diretamente, sem transferir o download e processamento ao servidor Next.

Para URLs conhecidamente inválidas, o helper devolverá ausência de miniatura. Os
componentes em escopo mostrarão o estado visual de “sem foto”, em vez de criar um
`<img>` quebrado ou com `src` vazio.

### Dados existentes

Não haverá alteração automática de banco durante deploy ou renderização. Um script
somente leitura listará produto, campo e URL suspeita. A limpeza será uma operação
separada e explícita depois de conferir o relatório no banco de produção; nenhuma
foto será apagada por heurística.

## Fluxo de erro

1. O operador cola uma URL.
2. O servidor valida e baixa a resposta com proteção SSRF.
3. Se não for imagem pública válida, a rota retorna `400` e não altera o registro.
4. Se for válida, normaliza, re-hospeda no Storage e persiste a URL permanente.
5. Ao ler dados antigos, a UI filtra fontes reconhecidamente inválidas antes de
   chamar `/_next/image`.

## Testes

Os testes de regressão devem comprovar:

- página de produto do Mercado Livre não vira URL otimizada;
- anúncio `produto.mercadolivre.com.br/MLB-...` não vira URL otimizada;
- URL assinada temporária do Bling não vira URL otimizada;
- `/_next/image` absoluto ou relativo não é aninhado;
- URL do Supabase Storage continua otimizada;
- falha de download em cada rota por URL retorna `400` e não chama o update do
  Prisma;
- download e re-hospedagem válidos continuam persistindo a URL do Storage;
- suíte completa e TypeScript permanecem limpos.

## Fora de escopo

- aumentar o timeout interno do otimizador do Next;
- alterar o healthcheck do container novamente;
- apagar automaticamente registros de produção;
- trocar o Storage ou usar transformação paga do Supabase;
- refatorações não relacionadas nos componentes de imagem.
