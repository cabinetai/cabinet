import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";

/**
 * Find the SQL migrations directory among candidate locations.
 *
 * Callers run from very different working directories: the Next.js process
 * (repo root in dev, the standalone root when packaged), the daemon bundled
 * to `server/cabinet-daemon.cjs` (its `__dirname` is the staged `server/`
 * dir), and tsx in dev. Probing candidates in order — and requiring at
 * least one `.sql` file, so an empty staged dir does not masquerade as a
 * valid one — keeps a single resolution rule (DRY) for both processes.
 *
 * Throws when no candidate has migrations. The previous behaviour —
 * silently returning when the directory was missing — let a packaged build
 * that forgot to ship `server/migrations/*.sql` boot "successfully" with an
 * out-of-date schema, so every later query against a newer table failed at
 * runtime (`no such table: social_posts`) instead of at startup.
 */
export function resolveMigrationsDir(candidates: string[]): string {
  const tried: string[] = [];
  for (const candidate of candidates) {
    if (!candidate) continue;
    tried.push(candidate);
    try {
      const hasSql = fs
        .readdirSync(candidate)
        .some((file) => file.endsWith(".sql"));
      if (hasSql) return candidate;
    } catch {
      // Candidate does not exist (or is unreadable); try the next one.
    }
  }
  throw new Error(
    `SQL migrations directory not found (tried: ${tried.join(", ")}). ` +
      `The packaged build is missing server/migrations/*.sql; refusing to ` +
      `start against a database whose schema may be out of date.`
  );
}

export function runSqlMigrations(
  db: Database.Database,
  migrationsDir: string
): void {
  // Fail loudly rather than silently skipping every migration: a missing
  // directory means the build that produced this database connection is
  // broken, and continuing only defers the failure to the first query
  // against a table that was never created.
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(
      `SQL migrations directory not found: ${migrationsDir}. ` +
        `Refusing to start against a database whose schema may be out of date.`
    );
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const appliedVersions = new Set<number>(
    (
      db.prepare("SELECT version FROM schema_version ORDER BY version").all() as {
        version: number;
      }[]
    ).map((row) => row.version)
  );

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .map((file) => {
      const versionMatch = file.match(/^(\d+)/);
      return versionMatch
        ? { file, version: Number.parseInt(versionMatch[1], 10) }
        : null;
    })
    .filter((entry): entry is { file: string; version: number } => entry !== null)
    // Numeric order, not lexical: "1000_x.sql" must run after "999_x.sql"
    // even though it sorts before it as a string.
    .sort((a, b) => a.version - b.version || a.file.localeCompare(b.file));

  if (migrationFiles.length === 0) {
    throw new Error(
      `No SQL migration files found in ${migrationsDir}. ` +
        `Refusing to start against a database whose schema may be out of date.`
    );
  }

  // Two files claiming one version make "applied" ambiguous — the second
  // would be silently skipped forever. Reject the ambiguity for the whole
  // set before applying anything.
  const seenVersions = new Map<number, string>();
  for (const { file, version } of migrationFiles) {
    const existing = seenVersions.get(version);
    if (existing) {
      throw new Error(
        `Duplicate SQL migration version ${version} in ${migrationsDir} (${existing} and ${file}).`
      );
    }
    seenVersions.set(version, file);
  }

  for (const { file, version } of migrationFiles) {
    if (appliedVersions.has(version)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    const applyMigration = db.transaction(() => {
      db.exec(sql);
      db.prepare(
        "INSERT INTO schema_version (version, applied_at) VALUES (?, datetime('now'))"
      ).run(version);
    });

    applyMigration();
  }
}
