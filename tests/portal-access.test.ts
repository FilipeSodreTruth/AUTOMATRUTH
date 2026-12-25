import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { portalAllowed } from "../lib/portal-access";

it("mantém o projeto da prévia no retorno do login interno", async () => {
  const response = await middleware(new NextRequest("http://localhost/portal?project=abc"));
  expect(new URL(response.headers.get("location")!).searchParams.get("next")).toBe("/portal?project=abc");
});
it("vincula a sessão à versão, validade e projeto da vitrine", () => {
  const access = { projectId: "a", revision: "r", expiresAt: null };
  const token = { scope: "portal" as const, sub: "r", projectId: "a", exp: Date.now() };
  expect(portalAllowed(access, token)).toBe(true);
  expect(portalAllowed(null, token)).toBe(false);
  expect(portalAllowed(access, null)).toBe(false);
  expect(portalAllowed(access, { ...token, scope: "session" })).toBe(false);
  expect(portalAllowed(access, { ...token, projectId: "b" })).toBe(false);
  expect(portalAllowed({ ...access, revision: "new" }, token)).toBe(false);
  expect(portalAllowed({ ...access, expiresAt: new Date(0) }, token)).toBe(false);
});
