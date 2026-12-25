// Creates .env from .env.example with random passwords. An existing .env is never changed.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env already exists, so nothing was changed.");
  process.exit(0);
}

const secret = () => randomBytes(18).toString("hex");
const [owner, app, seed] = [secret(), secret(), secret()];

const env = readFileSync(".env.example", "utf8")
  .replace("POSTGRES_PASSWORD=change-me", `POSTGRES_PASSWORD=${owner}`)
  .replace("APP_DB_PASSWORD=change-me", `APP_DB_PASSWORD=${app}`)
  .replace("receiptflow:change-me", `receiptflow:${owner}`)
  .replace("receiptflow_app:change-me", `receiptflow_app:${app}`)
  .replace("SEED_PASSWORD=change-me", `SEED_PASSWORD=${seed}`);

writeFileSync(".env", env, { mode: 0o600 });
console.log("Created .env. SEED_PASSWORD in that file is the password for the sample accounts.");
