import { describe, expect, it } from "vitest";

import { withProductionPoolDefaults } from "@/lib/prisma-url";

describe("withProductionPoolDefaults", () => {
  it("respeita o limite de conexoes explicitamente configurado", () => {
    const value = withProductionPoolDefaults("postgresql://user:pass@host:6543/postgres?pgbouncer=true&connection_limit=1", true);
    expect(value).toBeDefined();
    const result = new URL(value!);

    expect(result.searchParams.get("connection_limit")).toBe("1");
    expect(result.searchParams.get("pool_timeout")).toBe("30");
    expect(result.searchParams.get("sslmode")).toBe("require");
  });

  it("preserva a URL fora de producao", () => {
    const input = "postgresql://user:pass@host:6543/postgres?pgbouncer=true&connection_limit=1";

    expect(withProductionPoolDefaults(input, false)).toBe(input);
  });

  it("nao cria uma URL quando o build ainda nao recebeu a configuracao do banco", () => {
    expect(withProductionPoolDefaults(undefined, true)).toBeUndefined();
  });
});
