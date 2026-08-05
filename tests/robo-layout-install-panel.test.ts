// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";

const MAC_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.command -o ~/Desktop/nova-loja.command && chmod +x ~/Desktop/nova-loja.command';

const WINDOWS_COMMAND =
  'curl.exe -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.bat -o "$([Environment]::GetFolderPath(\'Desktop\'))\\nova-loja.bat"';

describe("LayoutRoboInstallPanel", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
  });

  it("mostra os dois comandos exatos e o aviso do Codex", () => {
    act(() => {
      root.render(createElement(LayoutRoboInstallPanel));
    });
    const code = Array.from(container.querySelectorAll("pre code")).map((n) => n.textContent);
    expect(code).toEqual([MAC_COMMAND, WINDOWS_COMMAND]);
    expect(container.textContent).toContain("Codex");
    expect(container.textContent).toContain("Vídeo de uso em breve");
  });

  it("copia o comando do Mac ao clicar em Copiar e mostra 'Copiado'", async () => {
    vi.useFakeTimers();
    act(() => {
      root.render(createElement(LayoutRoboInstallPanel));
    });
    const macButton = Array.from(container.querySelectorAll("button"))[0];

    await act(async () => {
      macButton.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(MAC_COMMAND);
    expect(macButton.textContent).toContain("Copiado");

    await act(async () => {
      vi.advanceTimersByTime(1800);
    });
    expect(macButton.textContent).toContain("Copiar");
  });
});
