import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { GET } from "@/app/api/health/route";
import { middleware } from "@/middleware";

describe("GET /api/health", () => {
  it("responde 200 sem consultar banco ou exigir sessao", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("fica publica para o health check sem cookie", async () => {
    const response = await middleware(new NextRequest("http://localhost/api/health"));

    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
