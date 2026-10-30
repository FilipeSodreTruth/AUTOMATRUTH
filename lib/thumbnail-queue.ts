// loading="lazy" ainda antecipa dezenas de imagens. Limite as cargas das
// miniaturas da lista, que compartilham o otimizador com a navegação do app.
export function createThumbnailQueue() {
  type Job = { start: (release: () => void) => void; active: boolean; finished: boolean };
  const waiting: Job[] = [];
  let active = 0;

  function finish(job: Job) {
    if (job.finished) return;
    job.finished = true;
    if (job.active) active--;
    else {
      const index = waiting.indexOf(job);
      if (index >= 0) waiting.splice(index, 1);
    }
    pump();
  }

  function pump() {
    while (active < 2 && waiting.length) {
      const job = waiting.shift()!;
      job.active = true;
      active++;
      job.start(() => finish(job));
    }
  }

  return {
    enqueue(start: Job["start"]) {
      const job: Job = { start, active: false, finished: false };
      waiting.push(job);
      pump();
      return () => finish(job);
    }
  };
}

export const thumbnailQueue = createThumbnailQueue();
