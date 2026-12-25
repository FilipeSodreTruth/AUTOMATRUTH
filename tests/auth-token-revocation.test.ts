import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signToken, verifyToken, type TokenPayload } from "@/lib/auth-token";

const previousSecret = process.env.AUTH_SECRET;
const removedUserIds = [
  "cmr4yta8m000yvr2oc7rykbn4",
  "cmrmh7wbt02zk48c48e36efh0",
  "cmu5m31h2008m13h0rzwai9vw",
  "cmr4ynt0i000gvr2oqzez2nr4",
];
const scopes: TokenPayload["scope"][] = [
  "session", "robot", "portal", "review", "oauth_state",
];

beforeEach(() => { process.env.AUTH_SECRET = "segredo-exclusivo-do-teste-de-revogacao"; });
afterEach(() => {
  if (previousSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = previousSecret;
});

describe("revogacao das contas removidas em 2026-10-26", () => {
  it.each(removedUserIds)("recusa tokens ainda assinados e nao expirados do usuario %s em todos os escopos", async sub => {
    for (const scope of scopes) {
      const token = await signToken({ scope, sub, projectId: "projeto-transferido", exp: Math.floor(Date.now() / 1000) + 86400 });
      expect(await verifyToken(token), scope).toBeNull();
    }
  });

  it.each(scopes)("preserva tokens de outros usuarios no escopo %s", async scope => {
    const payload: TokenPayload = { scope, sub: "usuario-ativo", exp: Math.floor(Date.now() / 1000) + 86400 };
    expect(await verifyToken(await signToken(payload))).toEqual(payload);
  });

  it("preserva a sessao do suporte que recebeu os projetos", async () => {
    const payload: TokenPayload = { scope: "session", sub: "cmr2jmjsg0000mridbgw7cxf7", exp: Math.floor(Date.now() / 1000) + 600 };
    expect(await verifyToken(await signToken(payload))).toEqual(payload);
  });

  it("preserva tokens legados sem identificador de usuario", async () => {
    const payload: TokenPayload = { scope: "oauth_state", exp: Math.floor(Date.now() / 1000) + 600 };
    expect(await verifyToken(await signToken(payload))).toEqual(payload);
  });
});

it("recusa os tokens antigos de captura mesmo antes de expirarem", async () => {
  for(const scope of ["extension","extension_pricing_competitors","extension_opportunity_research","extension_pricing_simulation"]) {
    const signed = await signToken({scope, exp:Math.floor(Date.now()/1000)+300} as TokenPayload);
    expect(await verifyToken(signed)).toBeNull();
  }
});
