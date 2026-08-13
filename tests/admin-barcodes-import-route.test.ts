import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));

const { barcodeFindMany, barcodeCreateMany } = vi.hoisted(() => ({
  barcodeFindMany: vi.fn(),
  barcodeCreateMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    barcodePoolCode: { findMany: barcodeFindMany, createMany: barcodeCreateMany }
  }
}));

import { POST } from "@/app/api/admin/barcodes/import/route";
import { getSessionUser } from "@/lib/session";

const adminUser = { id: "admin-1", email: "admin@truthcommerce.com.br", role: "admin" };
const operatorUser = { id: "user-1", email: "user@truthcommerce.com.br", role: "operador" };

function request(codes: string) {
  return new Request("http://localhost/api/admin/barcodes/import", {
    method: "POST",
    body: JSON.stringify({ codes })
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  barcodeFindMany.mockReset();
  barcodeCreateMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(adminUser as never);
  barcodeFindMany.mockResolvedValue([]);
  barcodeCreateMany.mockResolvedValue({ count: 0 });
});

describe("POST /api/admin/barcodes/import", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request("78912345"));
    expect(response.status).toBe(401);
  });

  it("usuario nao-admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(operatorUser as never);
    const response = await POST(request("78912345"));
    expect(response.status).toBe(403);
    expect(barcodeCreateMany).not.toHaveBeenCalled();
  });

  it("importa codigos validos e novos, conta invalidos", async () => {
    barcodeFindMany.mockResolvedValue([]);

    const response = await POST(request("78912345\nABC\n7891234567890"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, imported: 2, skipped: 0, invalid: 1 });
    expect(barcodeCreateMany).toHaveBeenCalledWith({
      data: [
        { code: "78912345", importedBy: "admin@truthcommerce.com.br" },
        { code: "7891234567890", importedBy: "admin@truthcommerce.com.br" }
      ],
      skipDuplicates: true
    });
  });

  it("codigo que ja existe no banco -> conta como skipped, nao duplica", async () => {
    barcodeFindMany.mockResolvedValue([{ code: "78912345" }]);

    const response = await POST(request("78912345\n7891234567890"));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, imported: 1, skipped: 1, invalid: 0 });
    expect(barcodeCreateMany).toHaveBeenCalledWith({
      data: [{ code: "7891234567890", importedBy: "admin@truthcommerce.com.br" }],
      skipDuplicates: true
    });
  });

  it("nenhum codigo valido -> nao chama createMany", async () => {
    const response = await POST(request("ABC\n123"));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, imported: 0, skipped: 0, invalid: 2 });
    expect(barcodeCreateMany).not.toHaveBeenCalled();
  });
});
