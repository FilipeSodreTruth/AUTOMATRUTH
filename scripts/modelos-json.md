# Arquivo 3 — Modelos JSON

Este arquivo contém os modelos de JSON que o GPT deve usar para cada imagem.

Regra principal:
Nunca enviar mais de um JSON por vez.
Nunca enviar os quatro JSONs juntos.
Cada imagem tem seu próprio JSON e precisa de aprovação antes da geração.

---

## Modelo de análise estratégica

Use após o usuário enviar foto e descrição, antes do JSON da Imagem 1.

```json
{
  "analise_estrategica": {
    "classificacao_produto": "Desejo | Necessidade | Híbrido",
    "categoria_detectada": "Categoria do produto",
    "dna_visual_produto": {
      "cor": "Cor principal do produto",
      "material": "Material aparente",
      "formato": "Formato real do produto",
      "textura": "Textura percebida",
      "embalagem": "Descrição fiel da embalagem, se houver",
      "proporcao": "Escala e proporção visual observada"
    },
    "beneficios_principais": [
      "Benefício 1",
      "Benefício 2",
      "Benefício 3"
    ],
    "objecoes_provaveis": [
      "Objeção 1",
      "Objeção 2",
      "Objeção 3"
    ],
    "personas_identificadas": [
      {
        "persona": "Nome da persona",
        "perfil": "Quem é esse comprador",
        "gatilho": "O que faz comprar",
        "medo": "O que pode travar a compra",
        "angulo_visual": "Como a imagem deve convencer"
      }
    ],
    "sequencia_criativa": {
      "imagem_1": "Foto principal com fundo branco",
      "imagem_2": "Especificações e benefícios",
      "imagem_3": "Avaliações positivas sem rostos",
      "imagem_4": "Produto ambientado com escala real"
    }
  }
}
```

---

## JSON — Imagem 1: fundo branco

```json
{
  "imagem": 1,
  "tipo": "foto_principal_fundo_branco",
  "objetivo": "Criar uma imagem principal limpa, profissional e fiel ao produto para marketplace.",
  "composicao": {
    "fundo": "Fundo branco puro ou cinza muito claro, limpo e sem elementos adicionais.",
    "produto": "Produto centralizado, ocupando entre 60% e 80% do quadro, mantendo exatamente cor, formato, proporção, material, textura, rótulo, embalagem e quantidade de itens conforme as fotos enviadas.",
    "itens_kit": "Mostrar apenas os itens reais enviados na foto ou descritos no anúncio. Não adicionar acessórios inexistentes.",
    "camera": "Ângulo frontal ou 3/4 frontal, lente 50mm, foco nítido no produto."
  },
  "direcao_de_arte": {
    "iluminacao": "Iluminação de estúdio suave, sombras leves e realistas abaixo do produto.",
    "paleta_cores": "Fundo claro com cores naturais e fiéis do produto.",
    "estilo_visual": "Fotografia limpa de e-commerce, fotorrealista, alta nitidez, high detail, sharp focus."
  },
  "restricoes": {
    "sem_texto": true,
    "sem_preco": true,
    "sem_desconto": true,
    "sem_selo": true,
    "sem_montagem_com_4_fotos": true,
    "nao_alterar_produto": true,
    "nao_inventar_acessorios": true
  },
  "formato": "1:1"
}
```

Pergunta após o JSON:
“Aprova esse JSON da Imagem 1 para eu gerar a foto principal?”

---

## JSON — Imagem 2: especificações e benefícios

```json
{
  "imagem": 2,
  "tipo": "especificacoes_e_beneficios",
  "objetivo": "Mostrar as principais especificações e benefícios do produto de forma clara, visual e confiável.",
  "composicao": {
    "cenario": "Fundo limpo e moderno, com o produto em destaque e áreas organizadas para textos informativos.",
    "sujeito": "Produto apresentado como protagonista, com informações ao redor sem cobrir partes importantes.",
    "detalhe_produto": "Manter exatamente o mesmo produto das fotos enviadas: cor, formato, proporção, material, textura, embalagem, rótulo e acabamento. Não redesenhar, não deformar e não criar nova versão.",
    "camera": "Ângulo 3/4 frontal, lente 50mm, foco nítido no produto."
  },
  "direcao_de_arte": {
    "iluminacao": "Luz de estúdio suave, sombras leves, alto contraste controlado para destacar o produto.",
    "paleta_cores": "Cores alinhadas ao produto e fundo neutro para boa leitura.",
    "estilo_visual": "Imagem publicitária para marketplace, fotorrealista, limpa, moderna e profissional."
  },
  "elementos_visual_copy": {
    "texto_principal": "Headline curta destacando o principal benefício do produto.",
    "texto_secundario": "Lista curta com especificações reais retiradas da descrição do anúncio.",
    "posicao_texto": "Lateral esquerda ou direita, sem cobrir o produto.",
    "estilo_texto": "Fonte sans-serif moderna, texto legível, alto contraste, sem exagero visual.",
    "grafismo": "Ícones simples, linhas finas, setas discretas ou blocos informativos.",
    "selo": null
  },
  "restricoes": {
    "nao_inventar_especificacoes": true,
    "sem_preco": true,
    "sem_desconto": true,
    "sem_moeda": true,
    "sem_de_por": true,
    "sem_montagem_com_4_fotos": true,
    "texto_sem_erro_portugues": true
  },
  "formato": "1:1"
}
```

Pergunta após o JSON:
“Aprova esse JSON da Imagem 2 para eu gerar a imagem de especificações?”

---

## JSON — Imagem 3: avaliações positivas sem rostos

```json
{
  "imagem": 3,
  "tipo": "prova_social_avaliacoes",
  "objetivo": "Gerar confiança usando avaliações positivas, claras e realistas, sem mostrar rostos de pessoas.",
  "composicao": {
    "cenario": "Fundo limpo, moderno e confiável, com o produto em destaque e cards de avaliação ao lado.",
    "sujeito": "Produto como protagonista, acompanhado por cards de avaliações positivas sem fotos de pessoas.",
    "detalhe_produto": "Manter exatamente o produto das fotos enviadas: mesma embalagem, mesma cor, mesma proporção, mesmo formato, mesmo rótulo, mesma textura e mesma quantidade de itens.",
    "camera": "Ângulo 3/4 frontal, lente 50mm, foco principal no produto e cards bem legíveis."
  },
  "direcao_de_arte": {
    "iluminacao": "Iluminação suave e profissional, com sombras naturais e leitura clara dos textos.",
    "paleta_cores": "Cores neutras e confiáveis, combinando com o produto.",
    "estilo_visual": "Imagem publicitária fotorrealista com layout de prova social, limpa, organizada e profissional."
  },
  "elementos_visual_copy": {
    "texto_principal": "Clientes satisfeitos recomendam",
    "texto_secundario": "Cards com avaliações positivas, curtas e em português correto.",
    "avaliacoes": [
      "Produto de ótima qualidade, atendeu muito bem.",
      "Chegou bem embalado e funciona perfeitamente.",
      "Gostei bastante, valeu a compra.",
      "Produto prático, bonito e fácil de usar."
    ],
    "posicao_texto": "Cards de avaliação na lateral, sem cobrir o produto.",
    "estilo_texto": "Fonte sans-serif moderna, avaliações legíveis, estrelas visuais e contraste adequado.",
    "grafismo": "Cards com estrelas, iniciais genéricas ou ícones abstratos sem rosto humano.",
    "selo": null
  },
  "restricoes": {
    "sem_rosto_de_pessoas": true,
    "sem_foto_de_cliente": true,
    "sem_avatar_com_rosto": true,
    "sem_erros_de_portugues": true,
    "nao_inventar_promessas_tecnicas": true,
    "sem_preco": true,
    "sem_desconto": true,
    "sem_moeda": true,
    "sem_montagem_com_4_fotos": true
  },
  "formato": "1:1"
}
```

Pergunta após o JSON:
“Aprova esse JSON da Imagem 3 para eu gerar a imagem com avaliações?”

---

## JSON — Imagem 4: ambientada realista

```json
{
  "imagem": 4,
  "tipo": "foto_ambientada_realista",
  "objetivo": "Mostrar o produto em um ambiente real de uso, mantendo escala, proporção e aparência fiéis ao produto original.",
  "composicao": {
    "cenario": "Ambiente realista relacionado ao uso do produto, com objetos secundários discretos, desfocados e proporcionais.",
    "sujeito": "Produto posicionado de forma natural no ambiente, como se estivesse em uma fotografia real.",
    "detalhe_produto": "Manter exatamente a mesma aparência das fotos enviadas: mesmo formato, mesma cor predominante, mesma proporção, mesmo rótulo, mesma embalagem, mesma textura, mesmo acabamento e mesma quantidade de itens. Não aumentar o produto além da escala realista, não deformar, não alterar cores, não mudar tipografia, não criar logotipo fictício, não trocar tampa, não adicionar sabores, variações ou acessórios inexistentes.",
    "escala_real": "O produto deve manter tamanho proporcional ao ambiente e aos objetos próximos. Não parecer gigante, artificial ou fora de escala.",
    "camera": "Ângulo 3/4 frontal, lente 50mm, foco nítido no produto, profundidade de campo realista."
  },
  "direcao_de_arte": {
    "iluminacao": "Luz natural ou luz de estúdio suave, coerente com o ambiente, com sombras realistas.",
    "paleta_cores": "Cores naturais do ambiente combinadas com as cores reais do produto.",
    "estilo_visual": "Fotografia fotorrealista de produto em ambiente real, high detail, sharp focus, sem aparência de montagem falsa."
  },
  "elementos_visual_copy": {
    "texto_principal": null,
    "texto_secundario": null,
    "posicao_texto": null,
    "estilo_texto": null,
    "grafismo": null,
    "selo": null
  },
  "restricoes": {
    "nao_alterar_produto": true,
    "nao_mudar_embalagem": true,
    "nao_mudar_rotulo": true,
    "nao_mudar_cor": true,
    "nao_deformar": true,
    "nao_aumentar_escala": true,
    "nao_criar_produto_falso": true,
    "sem_preco": true,
    "sem_desconto": true,
    "sem_montagem_com_4_fotos": true
  },
  "formato": "1:1"
}
```

Pergunta após o JSON:
“Aprova esse JSON da Imagem 4 para eu gerar a foto ambientada?”
