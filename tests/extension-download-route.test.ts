import { expect, test, vi } from "vitest";
import { GET } from "@/app/api/extension/download/route";
import { getSessionUser } from "@/lib/session";
vi.mock("@/lib/session", () => ({getSessionUser:vi.fn(), isCliente:(u:any)=>u.role==="client"}));

test("somente equipe interna baixa a última versão estável, sem guardar redirect antigo", async () => {
  vi.mocked(getSessionUser).mockResolvedValueOnce(null).mockResolvedValueOnce({role:"client"} as any).mockResolvedValueOnce({role:"admin"} as any);
  expect((await GET(new Request("https://app.test/api/extension/download"))).status).toBe(401);
  expect((await GET(new Request("https://app.test/api/extension/download"))).status).toBe(403);
  const download = await GET(new Request("https://app.test/api/extension/download"));
  expect(download.status).toBe(307);
  expect(download.headers.get("location")).toBe("https://github.com/FilipeSodreTruth/truth-vendas/releases/latest/download/truth-vendas.zip");
  expect(download.headers.get("cache-control")).toContain("no-store");
});

test("avisa a versão publicada apenas se o ZIP estiver disponível", async () => {
  vi.mocked(getSessionUser).mockResolvedValue({role:"admin"} as any);
  const info = () => GET(new Request("https://app.test/api/extension/download?version=1"));
  const fetchRelease = vi.fn().mockResolvedValueOnce(Response.json({tag_name:"v3.1.0",assets:[{name:"truth-vendas.zip"}]}))
    .mockResolvedValueOnce(Response.json({tag_name:"v3.2.0",assets:[]}));
  vi.stubGlobal("fetch",fetchRelease);
  try {
    expect(await (await info()).json()).toEqual({version:"3.1.0"});
    expect(await (await info()).json()).toEqual({version:null});
  } finally { vi.unstubAllGlobals(); }
});
