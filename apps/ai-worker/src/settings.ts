import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

const PROJECT_FOLDER = resolve(import.meta.dirname, "../../..");

const schema = z
  .object({
    KAFKA_BROKERS: z.string().min(1).default("127.0.0.1:9094"),
    TOPIC_PREFIX: z.string().default(""),
    STORAGE_DIR: z.string().min(1).default("storage"),
    AI_PROVIDER: z.enum(["google", "anthropic", "openai", "compatible"]).default("google"),
    AI_MODEL: z.string().trim().min(1).default("gemini-3.5-flash-lite"),
    // Empty is allowed: the worker then runs, and every receipt is typed by hand.
    AI_API_KEY: z.string().trim().default(""),
    AI_BASE_URL: z.union([z.literal(""), z.url()]).default(""),
  })
  .refine((settings) => settings.AI_PROVIDER !== "compatible" || settings.AI_BASE_URL, {
    path: ["AI_BASE_URL"],
    message: "needed when AI_PROVIDER is compatible",
  });

export type Settings = z.infer<typeof schema>;

// The .env file also holds database passwords. Only the settings above are read from it, so this service
// never has them.
export const readSettings = () => {
  const file = resolve(PROJECT_FOLDER, ".env");
  const fromFile =
    process.env.NODE_ENV !== "production" && existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const parsed = schema.safeParse({ ...fromFile, ...process.env });
  if (!parsed.success) {
    // Names and reasons only, so a key never reaches the logs.
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")} (${issue.message})`);
    throw new Error(`Check these settings: ${problems.join(", ")}`);
  }
  return { ...parsed.data, STORAGE_DIR: resolve(PROJECT_FOLDER, parsed.data.STORAGE_DIR) };
};
