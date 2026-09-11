/**
 * Runs async tasks one at a time per key, in the order they were enqueued.
 *
 * Motivating case: streamed agent stdout is appended to a conversation
 * transcript chunk by chunk. Each append awaits a couple of filesystem calls
 * before it writes, so firing them off concurrently lets them land in
 * completion order rather than arrival order, which splices the text. Queueing
 * by session id keeps the writes in stream order without blocking the caller.
 */
export interface KeyedSerialQueue {
  /**
   * Queue `task` behind anything already pending for `key`. The returned
   * promise settles with that task's result, so callers may await it or ignore
   * it; ordering holds either way. A rejected task does not break the chain —
   * later tasks for the same key still run.
   */
  enqueue(key: string, task: () => Promise<void>): Promise<void>;
  /** Resolves once everything currently queued for `key` has settled. */
  drain(key: string): Promise<void>;
  /** Number of keys with work in flight. Exposed for tests and diagnostics. */
  readonly size: number;
}

export function createKeyedSerialQueue(): KeyedSerialQueue {
  const chains = new Map<string, Promise<void>>();

  return {
    enqueue(key: string, task: () => Promise<void>): Promise<void> {
      const previous = chains.get(key) ?? Promise.resolve();
      const run = previous.then(task);
      // The stored chain swallows rejections so one failure cannot poison the
      // rest of the queue; the caller still sees the original error via `run`.
      const settled = run.then(
        () => undefined,
        () => undefined
      );
      chains.set(key, settled);
      void settled.then(() => {
        if (chains.get(key) === settled) chains.delete(key);
      });
      return run;
    },

    drain(key: string): Promise<void> {
      return chains.get(key) ?? Promise.resolve();
    },

    get size(): number {
      return chains.size;
    },
  };
}
