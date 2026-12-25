import { blingFetch } from "@/lib/bling-client";

export type BlingSalesChannel = {
  id: string;
  descricao: string;
  tipo: string;
  situacao: 1 | 2;
};

export type BlingProductStore = {
  id: string;
  codigo: string;
  preco: number;
  precoPromocional: number;
  produto: { id: number };
  loja: { id: number };
  fornecedorLoja?: { id: number };
  marcaLoja?: { id: number };
  categoriasProdutos?: Array<{ id: number }>;
  [key: string]: unknown;
};

export type ProductStoreLookup =
  | { status: "missing" }
  | { status: "ambiguous"; ids: string[] }
  | { status: "found"; binding: BlingProductStore };

export type UpdateProductStorePriceInput = {
  projectId: string;
  binding: BlingProductStore;
  approvedPriceCents: number;
};

export type UpdatedProductStore = {
  bindingId: string;
  priceCents: number;
  promotionalPriceCents: 0;
  httpStatus: number;
};

export type BlingExternalOperation =
  | "list_sales_channels"
  | "find_product_store"
  | "update_product_store"
  | "confirm_product_store";

export class BlingExternalError extends Error {
  readonly status: number | null;
  readonly operation: BlingExternalOperation;
  readonly retryable: boolean;
  readonly globalUnavailable: boolean;

  constructor(input: {
    message: string;
    status: number | null;
    operation: BlingExternalOperation;
    retryable: boolean;
    globalUnavailable: boolean;
    cause?: unknown;
  }) {
    super(input.message, input.cause === undefined
      ? undefined
      : { cause: input.cause });
    this.name = "BlingExternalError";
    this.status = input.status;
    this.operation = input.operation;
    this.retryable = input.retryable;
    this.globalUnavailable = input.globalUnavailable;
  }
}

type BlingSalesChannelResponse = {
  data?: Array<{
    id: string | number;
    descricao: string;
    tipo: string;
    situacao: 1 | 2;
  }>;
};

type BlingProductStoreResponse = {
  data?: Array<{
    id: string | number;
    codigo: string;
    preco: number;
    precoPromocional: number;
    produto: { id: number };
    loja: { id: number };
    fornecedorLoja?: { id: number };
    marcaLoja?: { id: number };
    categoriasProdutos?: Array<{ id: number }>;
    [key: string]: unknown;
  }>;
};

const PAGE_SIZE = 100;

export async function listBlingSalesChannels(projectId: string): Promise<BlingSalesChannel[]> {
  const channels: BlingSalesChannel[] = [];

  for (let pagina = 1; ; pagina += 1) {
    const response = await callBling(
      "list_sales_channels",
      () => blingFetch<BlingSalesChannelResponse>(
        "/canais-venda",
        { query: { pagina, limite: PAGE_SIZE, situacao: 1 } },
        projectId
      )
    );
    if (!response.ok) {
      throw externalHttpError(
        "list_sales_channels",
        response.status,
        response.status === 403
          ? "Sem permissão para listar canais de venda. Confira os escopos do aplicativo no Bling e reconecte este projeto."
          : `Erro ao listar lojas do Bling (HTTP ${response.status})`
      );
    }

    const page = Array.isArray(response.body?.data) ? response.body.data : [];
    channels.push(...page
      .filter((channel) => channel.situacao === 1)
      .map((channel) => ({
      id: String(channel.id),
      descricao: channel.descricao,
      tipo: channel.tipo,
      situacao: channel.situacao
    })));

    if (page.length < PAGE_SIZE) return channels;
  }
}

export async function findBlingProductStore(
  projectId: string,
  productId: number,
  storeId: number
): Promise<ProductStoreLookup> {
  const response = await callBling(
    "find_product_store",
    () => blingFetch<BlingProductStoreResponse>(
      "/produtos/lojas",
      { query: { idProduto: productId, idLoja: storeId } },
      projectId
    )
  );
  if (!response.ok) {
    throw externalHttpError(
      "find_product_store",
      response.status,
      response.status === 403
        ? "Sem permissão para consultar vínculos produto-loja. Confira o aplicativo no Bling e reconecte este projeto."
        : `Erro ao buscar vinculo produto-loja do Bling (HTTP ${response.status})`
    );
  }

  const bindings = Array.isArray(response.body?.data)
    ? response.body.data.map((item) => ({ ...item, id: String(item.id) }))
    : [];

  if (bindings.length === 0) return { status: "missing" };
  if (bindings.length > 1) {
    return {
      status: "ambiguous",
      ids: bindings.map((item) => item.id)
    };
  }
  const binding = bindings[0];
  if (Number(binding.produto?.id) !== productId || Number(binding.loja?.id) !== storeId ||
      !/^[1-9]\d*$/.test(binding.id)) {
    throw externalHttpError("find_product_store", 422, "O vínculo retornado pelo Bling não corresponde ao produto e à loja selecionados.");
  }
  return { status: "found", binding };
}

export async function updateBlingProductStorePrice(
  input: UpdateProductStorePriceInput
): Promise<UpdatedProductStore> {
  const { projectId, binding, approvedPriceCents } = input;
  const response = await callBling(
    "update_product_store",
    () => blingFetch(
      `/produtos/lojas/${encodeURIComponent(binding.id)}`,
      {
        method: "PUT",
        retry: false,
        auditPayload: {
          operation: "update_product_store",
          bindingId: binding.id,
          productId: binding.produto.id,
          storeId: binding.loja.id
        },
        body: {
          codigo: binding.codigo,
          preco: approvedPriceCents / 100,
          precoPromocional: 0, // preenchido, o Bling usa o promocional no lugar do preco
          produto: binding.produto,
          loja: binding.loja,
          ...(binding.fornecedorLoja !== undefined
            ? { fornecedorLoja: binding.fornecedorLoja }
            : {}),
          ...(binding.marcaLoja !== undefined
            ? { marcaLoja: binding.marcaLoja }
            : {}),
          ...(binding.categoriasProdutos !== undefined
            ? { categoriasProdutos: binding.categoriasProdutos }
            : {})
        }
      },
      projectId
    )
  );
  if (!response.ok) {
    throw externalHttpError(
      "update_product_store",
      response.status,
      response.status === 403
        ? "Sem permissão de escrita no vínculo produto-loja do Bling. Confira o aplicativo e reconecte o projeto."
        : response.status === 429
          ? "Limite de requisições do Bling atingido (HTTP 429). Aguarde e refaça a prévia antes de enviar."
          : `Erro ao atualizar vinculo produto-loja do Bling (HTTP ${response.status})`
    );
  }

  const verification = await findBlingProductStore(
    projectId,
    binding.produto.id,
    binding.loja.id
  );
  if (
    verification.status !== "found" ||
    verification.binding.id !== binding.id ||
    toCents(verification.binding.preco) !== approvedPriceCents ||
    toCents(verification.binding.precoPromocional) !== 0
  ) {
    throw new BlingExternalError({
      message:
        `Nao foi possivel confirmar a atualizacao do vinculo produto-loja ${binding.id}`,
      status: null,
      operation: "confirm_product_store",
      retryable: false,
      globalUnavailable: false
    });
  }

  return {
    bindingId: binding.id,
    priceCents: approvedPriceCents,
    promotionalPriceCents: 0,
    httpStatus: response.status
  };
}

function toCents(value: number): number {
  return Math.round(value * 100);
}

function externalHttpError(
  operation: BlingExternalOperation,
  rawStatus: number,
  message: string
): BlingExternalError {
  const status = rawStatus > 0 ? rawStatus : null;
  const retryable =
    status === null || status === 429 || status >= 500;
  return new BlingExternalError({
    message,
    status,
    operation,
    retryable,
    globalUnavailable: retryable
  });
}

async function callBling<T>(
  operation: BlingExternalOperation,
  call: () => Promise<T>
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof BlingExternalError) throw error;
    const client = readClientError(error);
    throw new BlingExternalError({
      message: error instanceof Error
        ? error.message
        : "Falha antes da resposta do Bling.",
      status: client.status,
      operation,
      retryable: client.retryable,
      globalUnavailable: client.globalUnavailable,
      cause: error
    });
  }
}

function readClientError(error: unknown): {
  status: number | null;
  retryable: boolean;
  globalUnavailable: boolean;
} {
  if (!error || typeof error !== "object") {
    return {
      status: null,
      retryable: false,
      globalUnavailable: false
    };
  }
  const candidate = error as Record<string, unknown>;
  return {
    status: typeof candidate.status === "number"
      ? candidate.status
      : null,
    retryable: candidate.retryable === true,
    globalUnavailable: candidate.globalUnavailable === true
  };
}
