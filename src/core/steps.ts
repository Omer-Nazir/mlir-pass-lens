/** Long work that can be stopped between steps: each `yield` is a place where others may get a turn. */
export type Steps<T> = Generator<undefined, T>;

/** How long work goes on before others get a turn. */
const TURN_MS = 10;

/** Does all steps at once. */
export function runSteps<T>(steps: Steps<T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * Does the steps with pauses, so that the window can show progress meanwhile.
 * Rejects at the next pause once `signal` is aborted.
 */
export async function runInTurns<T>(steps: Steps<T>, signal?: AbortSignal): Promise<T> {
  let turnEnd = Date.now() + TURN_MS;
  let step = steps.next();
  while (!step.done) {
    if (Date.now() >= turnEnd) {
      await new Promise((resolve) => setImmediate(resolve));
      signal?.throwIfAborted();
      turnEnd = Date.now() + TURN_MS;
    }
    step = steps.next();
  }
  return step.value;
}
