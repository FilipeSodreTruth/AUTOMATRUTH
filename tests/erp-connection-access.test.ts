import { describe, expect, it } from "vitest";
import { canManageErpConnection } from "@/lib/erp-connection-access";

describe("canManageErpConnection", () => {
  it.each([
    [{ role: "admin", isProjectOwner: false }, true],
    [{ role: "operador", isProjectOwner: false }, true],
    [{ role: "cliente", isProjectOwner: true }, true],
    [{ role: "cliente", isProjectOwner: false }, false]
  ])("aplica a politica para %o", (input, expected) => {
    expect(canManageErpConnection(input)).toBe(expected);
  });
});
