import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import {
  resolveMigrationsDir,
  runSqlMigrations,
} from "./sql-migrations";

function makeMigrationsDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cabinet-migrations-"));
  for (const [name, sql] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), sql);
  }
  return dir;
}

function tableNames(db: Database.Database): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
      )
      .all() as { name: string }[]
  ).map((row) => row.name);
}

test("runSqlMigrations fails loudly when the migrations directory is missing", () => {
  const db = new Database(":memory:");
  try {
    assert.throws(
      () => runSqlMigrations(db, "/nonexistent/cabinet-migrations"),
      /migrations directory not found/
    );
  } finally {
    db.close();
  }
});

test("resolveMigrationsDir throws when no candidate has .sql files", () => {
  const empty = makeMigrationsDir({ "README.md": "not a migration" });
  assert.throws(
    () => resolveMigrationsDir(["/nonexistent", empty]),
    /SQL migrations directory not found/
  );
});

test("resolveMigrationsDir returns the first candidate that has migrations", () => {
  const empty = makeMigrationsDir({});
  const good = makeMigrationsDir({
    "001_a.sql": "CREATE TABLE a (id TEXT);",
  });
  assert.equal(resolveMigrationsDir(["", "/nonexistent", empty, good]), good);
});

test("runSqlMigrations applies pending migrations once, in numeric order", () => {
  const dir = makeMigrationsDir({
    // Lexical order would run 1000 before 999; numeric order must not.
    "1000_b.sql": "CREATE TABLE b (id TEXT);",
    "999_a.sql": "CREATE TABLE a (id TEXT);",
    "notes.txt": "ignored",
  });
  const db = new Database(":memory:");
  try {
    runSqlMigrations(db, dir);
    assert.deepEqual(tableNames(db), ["a", "b", "schema_version"]);

    // Second run: already-applied versions are skipped, not re-executed
    // (re-executing CREATE TABLE without IF NOT EXISTS would throw).
    runSqlMigrations(db, dir);
    const versions = (
      db.prepare("SELECT version FROM schema_version ORDER BY version").all() as {
        version: number;
      }[]
    ).map((row) => row.version);
    assert.deepEqual(versions, [999, 1000]);
  } finally {
    db.close();
  }
});

test("runSqlMigrations rejects duplicate migration versions", () => {
  const dir = makeMigrationsDir({
    "001_a.sql": "CREATE TABLE a (id TEXT);",
    "001_b.sql": "CREATE TABLE b (id TEXT);",
  });
  const db = new Database(":memory:");
  try {
    assert.throws(() => runSqlMigrations(db, dir), /Duplicate SQL migration/);
    // The ambiguity is rejected before anything is applied.
    assert.deepEqual(tableNames(db), ["schema_version"]);
  } finally {
    db.close();
  }
});
