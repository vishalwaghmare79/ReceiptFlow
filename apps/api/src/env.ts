// Import this first in every entry point. In production, settings come from the environment instead.
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve(import.meta.dirname, "../../../.env");
if (process.env.NODE_ENV !== "production" && existsSync(file)) process.loadEnvFile(file);
