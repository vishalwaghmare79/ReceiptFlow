import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { migrate, readMigrations } from "../src/migrate.js";
import { website } from "../src/website.js";

// A database of its own, because these tests start from nothing.
const url = new URL(process.env.DATABASE_OWNER_URL ?? "");
const name = `${url.pathname.slice(1)}_migrate`;
const admin = new Client({ connectionString: url.href });
url.pathname = `/${name}`;

beforeAll(async () => {
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
});
afterAll(async () => {
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
});

const query = async (sql: string) => {
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await client.end();
  }
};

test("migrations are applied once, all or nothing, and a changed one is refused", async () => {
  const all = readMigrations();
  expect(await migrate(url.href)).toEqual(all.map((migration) => migration.name));
  expect(await migrate(url.href)).toEqual([]);

  const broken = {
    name: "99999999999999_broken",
    sql: "CREATE TABLE half (id int); SELECT nope();",
    checksum: "x",
  };
  await expect(migrate(url.href, [...all, broken])).rejects.toThrow(/nope/);
  expect(await query("SELECT to_regclass('half') AS found")).toEqual([{ found: null }]);
  expect(await migrate(url.href)).toEqual([]);

  const changed = all.map((migration) => ({ ...migration, checksum: "different" }));
  await expect(migrate(url.href, changed)).rejects.toThrow(/was changed after/);
});

test("two servers starting together do not apply a migration twice", async () => {
  const extra = { name: "99999999999998_extra", sql: "CREATE TABLE extra (id int);", checksum: "y" };
  const migrations = [...readMigrations(), extra];
  const results = await Promise.all([migrate(url.href, migrations), migrate(url.href, migrations)]);
  expect(results.flat()).toEqual([extra.name]);
});

test("the web app is served for pages, but missing files and API calls are not disguised as pages", async () => {
  const folder = mkdtempSync(join(tmpdir(), "receiptflow-web-"));
  mkdirSync(join(folder, "assets"));
  writeFileSync(join(folder, "index.html"), "<title>ReceiptFlow</title>");
  writeFileSync(join(folder, "assets", "app-abc123.js"), "1");
  const app = express().use(website(folder));

  for (const page of ["/", "/expenses/123", "/admin/people"]) {
    const res = await request(app).get(page).set("Accept", "text/html").expect(200);
    expect(res.text).toContain("ReceiptFlow");
    expect(res.headers["cache-control"]).toBe("no-cache");
  }
  const asset = await request(app).get("/assets/app-abc123.js").expect(200);
  expect(asset.headers["cache-control"]).toMatch(/max-age=31536000, immutable/);
  await request(app).get("/assets/old-file.js").set("Accept", "text/html").expect(404);
  await request(app).get("/../package.json").set("Accept", "application/json").expect(404);
});
