import test from "node:test";
import assert from "node:assert/strict";
import { createKeyedSerialQueue } from "./keyed-serial-queue";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("runs tasks for one key in enqueue order even when they finish out of order", async () => {
  const queue = createKeyedSerialQueue();
  const order: number[] = [];

  // Descending delays: unserialized, these would complete 4, 3, 2, 1.
  const pending = [40, 30, 20, 10].map((ms, index) =>
    queue.enqueue("session", async () => {
      await delay(ms);
      order.push(index);
    })
  );

  await Promise.all(pending);
  assert.deepEqual(order, [0, 1, 2, 3]);
});

test("reproduces the transcript append case: fire-and-forget writes stay ordered", async () => {
  const queue = createKeyedSerialQueue();
  const chunks = ["The ", "watcher ", "ran ", "clean ", "across ", "97 ", "boards"];
  let transcript = "";

  // Mirrors appendConversationTranscript: a couple of awaits before the write,
  // with the caller not awaiting the result.
  for (const chunk of chunks) {
    void queue.enqueue("session", async () => {
      await delay(Math.random() * 10);
      await delay(Math.random() * 10);
      transcript += chunk;
    });
  }

  await queue.drain("session");
  assert.equal(transcript, chunks.join(""));
});

test("keeps separate keys independent", async () => {
  const queue = createKeyedSerialQueue();
  const order: string[] = [];

  const slow = queue.enqueue("a", async () => {
    await delay(30);
    order.push("a");
  });
  const fast = queue.enqueue("b", async () => {
    order.push("b");
  });

  await Promise.all([slow, fast]);
  assert.deepEqual(order, ["b", "a"]);
});

test("a rejected task does not break the chain, and the caller still sees the error", async () => {
  const queue = createKeyedSerialQueue();
  const order: string[] = [];

  const failing = queue.enqueue("session", async () => {
    order.push("first");
    throw new Error("write failed");
  });
  const following = queue.enqueue("session", async () => {
    order.push("second");
  });

  await assert.rejects(failing, /write failed/);
  await following;
  assert.deepEqual(order, ["first", "second"]);
});

test("drain resolves immediately for an unknown key and clears finished chains", async () => {
  const queue = createKeyedSerialQueue();

  await queue.drain("never-used");

  await queue.enqueue("session", async () => {
    await delay(5);
  });
  await queue.drain("session");
  assert.equal(queue.size, 0);
});
