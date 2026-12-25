// Brings the database up to date when the server starts. Prisma's own command does the same, but it needs
// several seconds and a lot of space, which is too much for a small server that sleeps and wakes often.
// It uses Prisma's table, so either can be used at any time.
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "pg";

const FOLDER = resolve(import.meta.dirname, "../prisma/migrations");

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

export const readMigrations = (): Migration[] =>
  readdirSync(FOLDER, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const sql = readFileSync(join(FOLDER, name, "migration.sql"), "utf8");
      return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

export const migrate = async (url: string, migrations = readMigrations()) => {
  const client = new Client({ connectionString: url });
  await client.connect();
  const applied: string[] = [];
  try {
    // Only one at a time. It ends with the connection.
    await client.query("SELECT pg_advisory_lock(72707369)");
    await client.query(`CREATE TABLE IF NOT EXISTS _prisma_migrations (
      id VARCHAR(36) PRIMARY KEY NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      finished_at TIMESTAMPTZ,
      migration_name VARCHAR(255) NOT NULL,
      logs TEXT,
      rolled_back_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      applied_steps_count INTEGER NOT NULL DEFAULT 0
    )`);
    const { rows } = await client.query<{ migration_name: string; checksum: string }>(
      "SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
    );
    const done = new Map(rows.map((row) => [row.migration_name, row.checksum]));

    for (const { name, sql, checksum } of migrations) {
      const existing = done.get(name);
      if (existing === checksum) continue;
      if (existing) throw new Error(`Migration ${name} was changed after it was applied`);
      // All or nothing: a migration that fails halfway leaves no trace.
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, applied_steps_count)
           VALUES ($1, $2, now(), $3, 1)`,
          [randomUUID(), checksum, name],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      applied.push(name);
    }
  } finally {
    await client.end();
  }
  return applied;
};

if (import.meta.main) {
  const applied = await migrate(process.env.DATABASE_OWNER_URL ?? "");
  console.log(
    applied.length > 0 ? `Applied migrations: ${applied.join(", ")}` : "The database is up to date",
  );
}
