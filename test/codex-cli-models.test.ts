import test from "node:test";
import assert from "node:assert/strict";
import { codexCliProvider } from "../src/lib/agents/providers/codex-cli";

test("Codex provider exposes the GPT-5.6 family", () => {
  const models = codexCliProvider.models ?? [];
  for (const id of ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"]) {
    const model = models.find((candidate) => candidate.id === id);
    assert.ok(model, `${id} is missing`);
    assert.deepEqual(model.effortLevels?.map((effort) => effort.id), [
      "none",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
  }
});