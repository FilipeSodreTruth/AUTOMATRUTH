import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { GET } from "@/app/api/images/robot-scripts/route";

// O launcher/instalador do Mac acham a pasta com
// `find -mindepth 2 -maxdepth 2 -type d -name scripts`. Se o prefixo do zip
// mudar de nivel, a auto-atualizacao volta a falhar em silencio (foi o bug do
// tarball do GitHub em repo privado).
describe("/api/images/robot-scripts", () => {
  it("entrega o robo num zip com scripts/ exatamente 2 niveis abaixo da raiz", async () => {
    const zip = await JSZip.loadAsync(await (await GET(new Request("http://localhost/api/images/robot-scripts"))).arrayBuffer());
    const nomes = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(nomes).toContain("automatruth/scripts/codex-image-robot.mjs");
    // Toda dependência ESM local do robô precisa estar no pacote instalado.
    for (const name of nomes.filter(n => n.endsWith('.mjs'))) {
      const source = await zip.file(name)!.async('string');
      for (const match of source.matchAll(/from\s+["']\.\/([^"']+\.mjs)["']/g)) expect(nomes).toContain(`automatruth/scripts/${match[1]}`);
    }
    expect(nomes).toContain("automatruth/scripts/robo-fotos-launcher.command");
    for (const nome of nomes) expect(nome.split("/").slice(0, 2)).toEqual(["automatruth", "scripts"]);
  });
});
