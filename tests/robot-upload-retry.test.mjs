import { expect, it, vi } from "vitest";
import { uploadWithRetry } from "../scripts/codex-image-lib.mjs";

it("recupera 504 e queda de rede sem gerar outra imagem", async () => {
  const send = vi.fn().mockResolvedValueOnce(new Response("timeout", {status:504}))
    .mockRejectedValueOnce(new TypeError("network"))
    .mockResolvedValueOnce(Response.json({ok:true}));
  const wait = vi.fn();
  expect(await uploadWithRetry(send, wait)).toEqual({ok:true});
  expect(wait.mock.calls).toEqual([[5000],[15000]]);
});
it.each([[409,true,1],[401,true,1],[504,false,1],[503,true,3]])("HTTP %i com proteção %s", async (status, guarded, count) => {
  const send = vi.fn(async () => new Response("",{status}));
  await expect(uploadWithRetry(send, vi.fn(), guarded)).resolves.toMatchObject({ok:false,status});
  expect(send).toHaveBeenCalledTimes(count);
});
