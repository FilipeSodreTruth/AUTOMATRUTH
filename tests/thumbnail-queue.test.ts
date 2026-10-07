import { describe, expect, it } from "vitest";
import { createThumbnailQueue } from "@/lib/thumbnail-queue";

describe("fila de miniaturas", () => {
  it("inicia duas cargas e aguarda uma conclusão para começar a próxima", () => {
    const queue = createThumbnailQueue();
    const started: number[] = [];
    const release: Array<() => void> = [];
    for (let id = 0; id < 4; id++) queue.enqueue((done) => { started.push(id); release[id] = done; });
    expect(started).toEqual([0, 1]);
    release[1]();
    expect(started).toEqual([0, 1, 2]);
    release[0]();
    expect(started).toEqual([0, 1, 2, 3]);
  });

  it("remove cargas ainda não iniciadas quando a linha sai da tela", () => {
    const queue = createThumbnailQueue();
    const started: number[] = [];
    const release: Array<() => void> = [];
    queue.enqueue((done) => { started.push(0); release[0] = done; });
    queue.enqueue((done) => { started.push(1); release[1] = done; });
    const cancel = queue.enqueue(() => started.push(2));
    queue.enqueue(() => started.push(3));
    cancel();
    release[0]();
    expect(started).toEqual([0, 1, 3]);
  });

  it("cancelar uma carga ativa libera uma única vaga, mesmo com conclusão tardia", () => {
    const queue = createThumbnailQueue();
    const started: number[] = [];
    let release!: () => void;
    const cancel = queue.enqueue((done) => { started.push(0); release = done; });
    queue.enqueue(() => started.push(1));
    queue.enqueue(() => started.push(2));
    queue.enqueue(() => started.push(3));
    cancel();
    release();
    cancel();
    expect(started).toEqual([0, 1, 2]);
  });
});
