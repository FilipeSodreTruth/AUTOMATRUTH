import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { signToken, verifyToken } from "@/lib/auth-token";

const previous = {
  auth: process.env.AUTH_SECRET,
  ml: process.env.ML_CLIENT_SECRET
};

const payload = { scope: "session", sub: "u1", exp: Math.floor(Date.now() / 1000) + 600 } as const;

beforeEach(() => {
  delete process.env.AUTH_SECRET;
  delete process.env.ML_CLIENT_SECRET;
});

afterEach(() => {
  if (previous.auth === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = previous.auth;
  if (previous.ml === undefined) delete process.env.ML_CLIENT_SECRET;
  else process.env.ML_CLIENT_SECRET = previous.ml;
});

describe("segredo de assinatura de tokens", () => {
  it("falha quando AUTH_SECRET nao esta definido", async () => {
    await expect(signToken({ ...payload })).rejects.toThrow(/Defina AUTH_SECRET no ambiente/);
  });

  it("nao aceita ML_CLIENT_SECRET como fallback", async () => {
    process.env.ML_CLIENT_SECRET = "segredo-de-api-do-ml";

    await expect(signToken({ ...payload })).rejects.toThrow(/Defina AUTH_SECRET no ambiente/);
  });

  it("assina e verifica com AUTH_SECRET proprio", async () => {
    process.env.AUTH_SECRET = "test-secret";

    const token = await signToken({ ...payload });

    expect(await verifyToken(token)).toMatchObject({ scope: "session", sub: "u1" });
  });

  it("rejeita token assinado com outro segredo", async () => {
    process.env.AUTH_SECRET = "segredo-a";
    const token = await signToken({ ...payload });

    process.env.AUTH_SECRET = "segredo-b";

    expect(await verifyToken(token)).toBeNull();
  });
});
