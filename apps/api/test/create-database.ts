import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import "../src/env.js";

const API_FOLDER = resolve(import.meta.dirname, "..");
const MIGRATIONS = join(API_FOLDER, "prisma/migrations");

const connect = async (url: URL) => {
  const client = new Client({ connectionString: url.href });
  await client.connect();
  return client;
};

// Starting Prisma's command takes several seconds, so it only runs when a migration is new or has changed.
const isUpToDate = async (url: URL) => {
  const client = await connect(url);
  try {
    const { rows } = await client.query<{ name: string }>(
      "SELECT migration_name || ':' || checksum AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL",
    );
    const applied = new Set(rows.map((row) => row.name));
    return readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .every(({ name }) => {
        const sql = readFileSync(join(MIGRATIONS, name, "migration.sql"));
        return applied.has(`${name}:${createHash("sha256").update(sql).digest("hex")}`);
      });
  } catch {
    // A new database has no migrations table yet.
    return false;
  } finally {
    await client.end();
  }
};

// Migrates one test database, then copies it for each worker.
export default async ({ config }: TestProject) => {
  const owner = new URL(process.env.DATABASE_OWNER_URL ?? "");
  const client = await connect(owner);
  const name = `${owner.pathname.slice(1)}_test`;
  const quoted = client.escapeIdentifier(name);
  const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (found.rowCount === 0) await client.query(`CREATE DATABASE ${quoted}`);

  owner.pathname = `/${name}`;
  if (!(await isUpToDate(owner))) {
    execSync("npx prisma migrate deploy", {
      cwd: API_FOLDER,
      env: { ...process.env, DATABASE_OWNER_URL: owner.href },
      stdio: "pipe",
    });
  }

  for (let worker = 1; worker <= Number(config.maxWorkers); worker++) {
    const copy = client.escapeIdentifier(`${name}_${worker}`);
    await client.query(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${copy} TEMPLATE ${quoted}`);
  }
  await client.end();
};
