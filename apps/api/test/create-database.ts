import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { Client } from "pg";
import "../src/env.js";

export default async () => {
  const owner = new URL(process.env.DATABASE_OWNER_URL ?? "");
  const client = new Client({ connectionString: owner.href });
  await client.connect();
  const name = `${owner.pathname.slice(1)}_test`;
  const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (found.rowCount === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  await client.end();

  owner.pathname = `/${name}`;
  execSync("npx prisma migrate deploy", {
    cwd: resolve(import.meta.dirname, ".."),
    env: { ...process.env, DATABASE_OWNER_URL: owner.href },
    stdio: "pipe",
  });
};
