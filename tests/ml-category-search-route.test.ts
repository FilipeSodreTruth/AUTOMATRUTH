import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));

const { searchMlCategorySuggestions } = vi.hoisted(() => ({
  searchMlCategorySuggestions: vi.fn()
}));
vi.mock("@/lib/ml-pricing-category", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ml-pricing-category")>(
    "@/lib/ml-pricing-category"
  );
  return { ...actual, searchMlCategorySuggestions };
});

import { POST } from "@/app/api/ml/category-search/route";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/ml/category-search", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  searchMlCategorySuggestions.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  searchMlCategorySuggestions.mockResolvedValue([
    {
      categoryId: "MLB123",
      categoryName: "Categoria sugerida",
      categoryPath: [],
      domainId: "MLB-TEST",
      domainName: "Teste"
    }
  ]);
});

describe("POST /api/ml/category-search", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request({ query: "blusa" }));

    expect(response.status).toBe(401);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request({ query: "blusa" }));

    expect(response.status).toBe(403);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("retorna 400 com query vazia", async () => {
    const response = await POST(request({ query: "" }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("retorna 400 sem query no corpo", async () => {
    const response = await POST(request({}));

    expect(response.status).toBe(400);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("busca e retorna as sugestões", async () => {
    const response = await POST(request({ query: "blusa térmica feminina" }));
    const body = await response.json();

    expect(searchMlCategorySuggestions).toHaveBeenCalledWith("blusa térmica feminina", 3, true);
    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      suggestions: [
        {
          categoryId: "MLB123",
          categoryName: "Categoria sugerida",
          categoryPath: [],
          domainId: "MLB-TEST",
          domainName: "Teste"
        }
      ]
    });
  });
});
