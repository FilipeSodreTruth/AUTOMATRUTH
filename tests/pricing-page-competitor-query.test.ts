import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false)
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const { pricingRunFindFirst, productReviewFindMany } = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: { findMany: productReviewFindMany }
  }
}));

import PricingPage from "@/app/precificacao/page";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.mocked(getSessionUser).mockResolvedValue({
    id: "u1",
    email: "u@x",
    name: null,
    role: "operador",
    theme: null
  });
  vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as any);
  pricingRunFindFirst.mockResolvedValue(null);
  productReviewFindMany.mockResolvedValue([]);
});

describe("fila de concorrentes da pagina de precificacao", () => {
  it("consulta pais explicitos e relationType nulo, excluindo somente variation", async () => {
    await PricingPage();

    expect(productReviewFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        projectId: "project-1",
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ]
      }
    }));
  });
});
