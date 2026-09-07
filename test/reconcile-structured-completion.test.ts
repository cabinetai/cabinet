import test from "node:test";
import assert from "node:assert/strict";
import {
  transcriptShowsCompletedRun,
  transcriptShowsStructuredCompletion,
} from "@/lib/agents/conversation-store";

const CABINET_BLOCK = [
  "Did the work.",
  "",
  "```cabinet",
  "SUMMARY: Reviewed the roadmap and updated notes.",
  "CONTEXT: nothing blocking.",
  "```",
].join("\n");

test("codex cabinet block completes without a Claude prompt tail", () => {
  assert.equal(transcriptShowsCompletedRun(CABINET_BLOCK), false);
  assert.equal(
    transcriptShowsStructuredCompletion(CABINET_BLOCK, "codex_local"),
    true
  );
});

test("ordinary error-like prose does not fail a completed codex run", () => {
  const prose =
    "Strategy note: the current model is not supported and codex failed earlier.\n" +
    CABINET_BLOCK;
  assert.equal(transcriptShowsStructuredCompletion(prose, "codex_local"), true);
});

test("real codex error tokens fail a structured run", () => {
  for (const error of [
    '{"type":"error","error":{"type":"invalid_request_error"}}',
    '{"type":"turn.failed"}',
  ]) {
    assert.equal(
      transcriptShowsStructuredCompletion(`${CABINET_BLOCK}\n${error}`, "codex_local"),
      false
    );
  }
});