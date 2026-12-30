import path from "path";
import fs from "fs";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import type DatabaseConstructor from "better-sqlite3";
import { DATA_DIR } from "@/lib/storage/path-utils";
import { runFileMigrationsSync } from "@/lib/system/file-migrations";
import {
  resolveMigrationsDir,
  runSqlMigrations,
} from "@/lib/system/sql-migrations";
import { ensureBetterSqlite3 } from "@/lib/system/preflight-sqlite";

const localRequire = createRequire(import.meta.url);

const DB_PATH = path.join(DATA_DIR, ".cabinet.db");
// The Next.js process runs from different directories in dev (repo root)
// and when packaged (standalone root, where prepare-electron-package.mjs
// stages server/migrations). Probe every plausible location; resolution
// throws — instead of silently skipping all migrations — when none has
// any .sql files.
const MIGRATIONS_DIR_CANDIDATES = [
  process.env.CABINET_MIGRATIONS_DIR ?? "",
  path.join(process.cwd(), "server", "migrations"),
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "server",
    "migrations"
  ),
  path.join(process.cwd(), "migrations"),
];

type DBInstance = DatabaseConstructor.Database;

let _db: DBInstance | null = null;
let _Database: typeof DatabaseConstructor | null = null;

function loadDatabaseClass(): typeof DatabaseConstructor {
  if (_Database) return _Database;
  ensureBetterSqlite3();
  _Database = localRequire("better-sqlite3") as typeof DatabaseConstructor;
  return _Database;
}

/**
 * Get the singleton database connection for use in Next.js API routes.
 * Initializes the database and runs pending migrations on first call.
 */
export function getDb(): DBInstance {
  if (_db) return _db;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  runFileMigrationsSync();

  const Database = loadDatabaseClass();
  _db = new Database(DB_PATH);

  _db.pragma("journal_mode = WAL");
  _db.pragma("foreign_keys = ON");

  runMigrations(_db);

  return _db;
}

function runMigrations(db: DBInstance): void {
  runSqlMigrations(db, resolveMigrationsDir(MIGRATIONS_DIR_CANDIDATES));
}

export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}
