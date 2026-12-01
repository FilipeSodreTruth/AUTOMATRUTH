import { it, expect } from "vitest";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { AddressInfo } from "node:net";

it("executa a atualização e conserva a última versão completa após download inválido", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "robo-update-"));
  const files = { "codex-image-robot.mjs": "console.log('foto-teste-atualizada')" };
  let version = createHash("sha256").update(JSON.stringify(files)).digest("hex");
  const server = createServer((req, res) => {
    if (req.url !== "/api/images/robot-scripts?formato=json&token=teste") res.statusCode = 404;
    res.end(JSON.stringify({ files, version }));
  });
  try {
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const start = () => promisify(execFile)(process.execPath, [resolve("scripts/abrir-robo.mjs"), "--base-url", url, "--token", "teste"], { cwd });
    expect((await start()).stdout).toContain("foto-teste-atualizada");
    version = "invalida";
    const offline = await start();
    expect(offline.stderr).toContain("Pacote inválido");
    expect(offline.stdout).toContain("foto-teste-atualizada");
  } finally {
    server.close();
    await rm(cwd, { recursive: true, force: true });
  }
});
