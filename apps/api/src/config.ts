import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  API_PORT: z.coerce.number().int().default(4100),
  WEB_ORIGIN: z.url().default("http://localhost:5180"),
  KAFKA_BROKERS: z.string().min(1).default("127.0.0.1:9094"),
  // Keeps test events apart from real ones on the same broker.
  TOPIC_PREFIX: z.string().default(""),
  STORAGE_DIR: z.string().min(1).default("storage"),
  // The built web app. Empty during development, when Vite serves it.
  WEB_DIR: z.string().default(""),
  // Lets visitors try the app without an account.
  DEMO: z
    .enum(["on", "off", ""])
    .default("off")
    .transform((value) => value === "on"),
  // How many proxies sit in front of the API. Needed to read the visitor's real address.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names only, so a bad value such as a password never reaches the logs.
  const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
  throw new Error(`Missing or invalid settings: ${names}. Run "npm run setup" to create .env.`);
}

export const config = { ...parsed.data, isProduction: parsed.data.NODE_ENV === "production" };
