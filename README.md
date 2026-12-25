# AutomaTruth

App interno da Truth Commerce que transforma planilhas de produtos em anúncios prontos para marketplace: casa cada item com o Mercado Livre, gera título, descrição e imagens com IA, calcula o preço e exporta para o ERP do cliente (Bling ou Olist/Tiny).

## Rodar no seu computador

```bash
npm install
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
npm run prisma:migrate
npm run db:seed
npm run dev
```

Abra `http://localhost:3000`. As variáveis estão explicadas em `.env.example`.

## Conferir

```bash
npx tsc --noEmit
npm test
```

As convenções do projeto são testes: `tests/convencoes.test.ts`.

## Guias para pessoas

- [Banco de desenvolvimento](docs/AMBIENTE-DEV.md)
- [Deploy e rollback no EasyPanel](docs/deploy-imagem-pronta.md)
- [Robô de fotos e varredura do Mercado Livre](ROBO-IMAGENS.md)
- [Piloto de oportunidades](docs/oportunidades-piloto-operacao.md)
- [Pendências de operação](docs/pendencias.md)

O histórico de sessões, planos e specs anteriores a 2026-12-25 está no git: `git show e7cef133:HANDOFF.md`.
