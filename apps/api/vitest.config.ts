import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "test/create-database.ts",
    setupFiles: "test/environment.ts",
    // Each worker has its own database, so the test files can run at the same time.
    maxWorkers: 2,
    // Allows for a computer that is busy or short of memory.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
