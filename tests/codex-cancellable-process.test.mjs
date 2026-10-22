import { expect, it } from "vitest";
import { runCodexProcess } from "../scripts/codex-image-lib.mjs";
it("captura stdout/stderr e espera o processo terminar", async () => {
  const result = await runCodexProcess(process.execPath, ["-e", 'process.stdin.on("data", d => process.stdout.write(d));process.stderr.write("aviso")'], { input: "prompt" });
  expect(result).toMatchObject({ status: 0, cancelled: false, stdout: "prompt", stderr: "aviso" });
});
it("cancelar encerra um subprocesso em andamento", async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 150);
  try {
    const result = await runCodexProcess(process.execPath, ["-e", 'setInterval(() => {}, 1000)'], { signal: controller.signal });
    expect(result.cancelled).toBe(true); expect(result.status).not.toBe(0);
  } finally { clearTimeout(timer); }
});
it("cancelamento anterior nem inicia o comando", async () => {
  const controller = new AbortController(); controller.abort();
  expect(await runCodexProcess("nao-existe", [], { signal: controller.signal })).toEqual({ cancelled: true });
});
it("erro ao iniciar retorna ENOENT em vez de quebrar o robô", async () => {
  expect((await runCodexProcess("/nao-existe/codex", [])).error.code).toBe("ENOENT");
});
