import "../src/env.js";

// Never the development database.
export const testUrl = (name: "DATABASE_URL" | "DATABASE_OWNER_URL") => {
  const url = new URL(process.env[name] ?? "");
  if (!url.pathname.endsWith("_test")) url.pathname += "_test";
  return url.href;
};

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = testUrl("DATABASE_URL");
process.env.DATABASE_OWNER_URL = testUrl("DATABASE_OWNER_URL");
