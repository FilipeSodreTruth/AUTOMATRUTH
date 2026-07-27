import { blingFetch } from "@/lib/bling-client";

export type BlingSalesChannel = {
  id: string;
  descricao: string;
  tipo: string;
  situacao: 1 | 2;
};

type BlingSalesChannelResponse = {
  data?: Array<{
    id: string | number;
    descricao: string;
    tipo: string;
    situacao: 1 | 2;
  }>;
};

const PAGE_SIZE = 100;

export async function listBlingSalesChannels(projectId: string): Promise<BlingSalesChannel[]> {
  const channels: BlingSalesChannel[] = [];

  for (let pagina = 1; ; pagina += 1) {
    const response = await blingFetch<BlingSalesChannelResponse>(
      "/canais-venda",
      { query: { pagina, limite: PAGE_SIZE, situacao: 1 } },
      projectId
    );
    if (!response.ok) {
      throw new Error(`Erro ao listar lojas do Bling (HTTP ${response.status})`);
    }

    const page = Array.isArray(response.body?.data) ? response.body.data : [];
    channels.push(...page.map((channel) => ({
      id: String(channel.id),
      descricao: channel.descricao,
      tipo: channel.tipo,
      situacao: channel.situacao
    })));

    if (page.length < PAGE_SIZE) return channels;
  }
}
