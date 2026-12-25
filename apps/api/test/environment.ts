import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../src/env.js";

// Never the development database.
export const testUrl = (name: "DATABASE_URL" | "DATABASE_OWNER_URL") => {
  const url = new URL(process.env[name] ?? "");
  if (!url.pathname.includes("_test")) url.pathname += `_test_${process.env.VITEST_POOL_ID}`;
  return url.href;
};

process.env.NODE_ENV = "test";
process.env.DEMO = "on";
process.env.TOPIC_PREFIX = "test.";
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), "receiptflow-"));
process.env.DATABASE_URL = testUrl("DATABASE_URL");
process.env.DATABASE_OWNER_URL = testUrl("DATABASE_OWNER_URL");
