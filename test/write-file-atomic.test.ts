import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Import the real module. writeFileAtomic must retry a transient EPERM on
// rename (the Windows file-watcher race that dropped meta.json writes) and
// still land the final content atomically.
import { writeFileAtomic } from "@/lib/storage/fs-operations";

test("writeFileAtomic writes content and cleans up the temp file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cab-atomic-"));
  const target = join(dir, "meta.json");
  try {
    await writeFileAtomic(target, '{"ok":true}');
    assert.equal(readFileSync(target, "utf8"), '{"ok":true}');
    // overwrite an existing file (the rename-over-target case that EPERMs on Windows)
    await writeFileAtomic(target, '{"ok":2}');
    assert.equal(readFileSync(target, "utf8"), '{"ok":2}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Reaches into the module's fs binding to force a couple of transient EPERMs,
// proving the retry loop recovers instead of throwing (mirrors the Windows race).
test("renameWithRetry recovers from transient EPERM", async () => {
  const fs = (await import("node:fs/promises")).default;
  const realRename = fs.rename.bind(fs);
  let failsLeft = 2;
  // @ts-expect-error test shim
  fs.rename = async (from: string, to: string) => {
    if (failsLeft-- > 0) {
      const e = new Error("EPERM: operation not permitted, rename") as NodeJS.ErrnoException;
      e.code = "EPERM";
      throw e;
    }
    return realRename(from, to);
  };
  const dir = mkdtempSync(join(tmpdir(), "cab-atomic-retry-"));
  const target = join(dir, "meta.json");
  try {
    await writeFileAtomic(target, "retried");
    assert.equal(readFileSync(target, "utf8"), "retried");
    assert.equal(failsLeft, -1, "should have consumed both transient failures");
  } finally {
    // @ts-expect-error restore
    fs.rename = realRename;
    rmSync(dir, { recursive: true, force: true });
  }
});
