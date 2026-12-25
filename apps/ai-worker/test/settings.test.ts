import { afterEach, expect, test, vi } from "vitest";
import { readSettings } from "../src/settings.js";

afterEach(() => vi.unstubAllEnvs());

test("a compatible service needs an address, and errors never show the key", () => {
  vi.stubEnv("AI_PROVIDER", "compatible");
  vi.stubEnv("AI_API_KEY", "secret-key-123");
  vi.stubEnv("AI_BASE_URL", "");
  let message = "";
  try {
    readSettings();
  } catch (error) {
    message = String(error);
  }
  expect(message).toMatch(/AI_BASE_URL/);
  expect(message).not.toContain("secret-key-123");
});

test("this service never holds the database password", () => {
  vi.stubEnv("AI_PROVIDER", "google");
  expect(Object.keys(readSettings()).filter((name) => /DATABASE|POSTGRES|PASSWORD/.test(name))).toEqual([]);
  expect(process.env.DATABASE_URL).toBeUndefined();
});
