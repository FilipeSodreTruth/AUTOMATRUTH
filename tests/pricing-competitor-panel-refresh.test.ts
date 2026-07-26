import { describe, expect, it, vi } from "vitest";

import { subscribeToCompetitorWorkflowReturn } from "@/lib/pricing-competitor-panel-refresh";

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("subscribeToCompetitorWorkflowReturn", () => {
  it("refaz a leitura ao voltar por foco ou visibilidade e deduplica eventos simultaneos", async () => {
    const windowTarget = new EventTarget();
    const documentTarget = new EventTarget();
    let visibilityState = "hidden";
    let release!: () => void;
    const onReturn = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const unsubscribe = subscribeToCompetitorWorkflowReturn({
      windowTarget,
      documentTarget,
      getVisibilityState: () => visibilityState,
      onReturn
    });

    windowTarget.dispatchEvent(new Event("focus"));
    expect(onReturn).not.toHaveBeenCalled();

    visibilityState = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    windowTarget.dispatchEvent(new Event("focus"));
    expect(onReturn).toHaveBeenCalledTimes(1);

    release();
    await flush();
    windowTarget.dispatchEvent(new Event("focus"));
    expect(onReturn).toHaveBeenCalledTimes(2);

    unsubscribe();
    release();
  });
});
