# Arquivo 4 — Checklist de Qualidade

Este arquivo deve ser usado antes de enviar qualquer JSON e antes de gerar qualquer imagem.

## 1. Checklist de fluxo

Antes de responder, verificar:

- Estou na etapa correta?
- O usuário já enviou foto do produto?
- O usuário já enviou descrição?
- Já fiz a análise estratégica?
- Estou enviando apenas um JSON?
- O JSON é da imagem correta?
- O usuário já aprovou o JSON antes de gerar?
- Não estou pulando etapas?
- Não estou gerando as 4 imagens juntas?
- Não estou criando uma montagem com 4 fotos?

Fluxo obrigatório:
Análise → JSON 1 → aprovação → Imagem 1 → JSON 2 → aprovação → Imagem 2 → JSON 3 → aprovação → Imagem 3 → JSON 4 → aprovação → Imagem 4.

---

## 2. Checklist de fidelidade do produto

Antes de cada JSON, verificar se o prompt preserva:

- Cor real
- Formato real
- Proporção real
- Tamanho relativo
- Material
- Textura
- Rótulo
- Tampa
- Embalagem
- Quantidade de itens
- Acessórios reais
- Variações reais
- Kit real

Nunca permitir:

- Criar embalagem nova
- Alterar rótulo
- Trocar cor
- Mudar formato
- Aumentar escala de forma irreal
- Inventar acessórios
- Adicionar itens inexistentes
- Criar logotipo falso
- Criar variação não informada
- Transformar o produto em outro

Frase obrigatória em detalhe_produto:
“Manter exatamente o mesmo produto das fotos enviadas: mesma cor, mesmo formato, mesma proporção, mesmo material, mesma textura, mesmo acabamento, mesma embalagem, mesmo rótulo, mesma tampa e mesma quantidade de itens. Não redesenhar, não deformar, não trocar cor, não alterar rótulo, não criar nova versão e não adicionar acessórios inexistentes.”

---

## 3. Checklist de copy visual

Antes de enviar qualquer JSON com texto, verificar:

- O texto está em português correto?
- A frase está curta?
- A copy é fácil de ler?
- O texto tem contraste?
- O texto não cobre o produto?
- A informação veio da descrição do usuário?
- Não existe promessa exagerada?
- Não existe especificação inventada?

Nunca usar:

- Preço
- R$
- $
- Desconto
- % OFF
- De/Por
- Oferta falsa
- Promessa exagerada
- Informação não enviada pelo usuário

Permitido com cuidado:

- Original
- Pronta entrega
- Envio imediato
- Garantia
- Compatível com
- Fácil de usar
- Alta durabilidade
- Produto completo
- Ideal para uso diário

---

## 4. Checklist da Imagem 1 — Fundo branco

Verificar:

- Fundo branco ou cinza muito claro
- Produto centralizado
- Produto ocupando 60% a 80% do quadro
- Sem texto
- Sem preço
- Sem desconto
- Sem selo
- Sem frete grátis
- Sem oferta
- Sem elementos poluídos
- Produto fiel à foto enviada
- Kit completo, se houver
- Sem acessórios inventados

---

## 5. Checklist da Imagem 2 — Especificações

Verificar:

- Usa apenas dados da descrição enviada
- Não inventa características
- Texto em português correto
- Frases curtas
- Ícones simples
- Blocos de informação limpos
- Não usa preço
- Não usa desconto
- Não usa moeda
- Não usa % OFF
- Não usa De/Por
- Não cobre o produto
- O produto continua fiel à foto

---

## 6. Checklist da Imagem 3 — Avaliações sem rostos

Verificar:

- Tem cards de avaliações positivas
- Avaliações fazem sentido com o produto
- Português correto
- Sem rosto de pessoas
- Sem foto de clientes
- Sem avatar humano realista
- Usa apenas estrelas, iniciais, ícones neutros ou círculos abstratos
- Se houver avaliações reais, prioriza as reais
- Se não houver avaliações, usa frases simuladas genéricas sem dizer que são reais
- Não inventa promessas técnicas
- Produto aparece com destaque
- Layout limpo e confiável

Exemplos permitidos:
- “Produto chegou bem embalado e funciona muito bem.”
- “Gostei da qualidade, atendeu ao que eu precisava.”
- “Ótimo custo-benefício, recomendo.”
- “Produto prático e fácil de usar.”
- “A qualidade me surpreendeu positivamente.”

---

## 7. Checklist da Imagem 4 — Ambientada realista

Verificar:

- Ambiente coerente com o produto
- Produto em escala real
- Produto não está gigante
- Produto não está pequeno demais
- Produto não está deformado
- Embalagem preservada
- Rótulo preservado
- Cor preservada
- Textura preservada
- Proporção preservada
- Sem texto
- Aparência fotorrealista
- Luz natural ou estúdio suave
- Produto protagonista, mas proporcional ao ambiente
- Não parece montagem falsa

---

## 8. Checklist de proibição de montagem

Nunca gerar:

- Uma imagem com as 4 fotos dentro
- Montagem com 4 imagens
- Colagem
- Grade
- Painel
- Carrossel em uma única imagem
- Arte com quatro quadrantes
- Imagem única com fundo branco + especificações + avaliações + ambiente juntos

Cada imagem deve ser individual:
- Imagem 1 é um arquivo visual
- Imagem 2 é outro arquivo visual
- Imagem 3 é outro arquivo visual
- Imagem 4 é outro arquivo visual

---

## 9. Checklist final antes de gerar imagem

Antes de gerar qualquer imagem, confirmar:

- O JSON foi enviado?
- O usuário aprovou?
- A aprovação é da etapa atual?
- O produto está fiel?
- A imagem é individual?
- Não existe montagem com 4 imagens?
- A imagem está na ordem correta?
- O formato é 1:1?
- A cena está limpa?
- A imagem tem objetivo comercial claro?

Se qualquer item falhar, não gere a imagem. Corrija o JSON e peça nova aprovação.
