import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaConstructor } = vi.hoisted(() => ({
  prismaConstructor: vi.fn(function PrismaClientMock(this: { instance: number }) {
    this.instance = prismaConstructor.mock.calls.length;
  })
}));

vi.mock("@prisma/client", () => ({
  PrismaClient: prismaConstructor
}));

describe("PrismaClient singleton", () => {
  beforeEach(() => {
    delete (globalThis as typeof globalThis & { prisma?: unknown }).prisma;
    prismaConstructor.mockClear();
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    delete (globalThis as typeof globalThis & { prisma?: unknown }).prisma;
    vi.unstubAllEnvs();
  });

  it("reutiliza a mesma instancia entre bundles carregados em producao", async () => {
    const first = (await import("@/lib/prisma")).prisma;

    vi.resetModules();
    const second = (await import("@/lib/prisma")).prisma;

    expect(second).toBe(first);
    expect(prismaConstructor).toHaveBeenCalledTimes(1);
  });
});
