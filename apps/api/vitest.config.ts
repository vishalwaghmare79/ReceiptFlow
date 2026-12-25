import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "test/create-database.ts",
    setupFiles: "test/environment.ts",
    // The test files share one database.
    fileParallelism: false,
  },
});
