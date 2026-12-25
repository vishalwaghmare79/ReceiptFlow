// Fails when a package has a serious known vulnerability, apart from the ones accepted here with a reason.
import { spawnSync } from "node:child_process";

const ACCEPTED = {
  // Fixed only in version 8, which the Kafka client's installer cannot use yet. It runs only during
  // installation, to unpack Confluent's own download, and never opens files from users.
  tar: "https://github.com/confluentinc/confluent-kafka-javascript",
};

const { stdout } = spawnSync("npm audit --json", { shell: true, encoding: "utf8", maxBuffer: 50_000_000 });
const { vulnerabilities } = JSON.parse(stdout);
if (!vulnerabilities) throw new Error("npm audit did not return a result");

const problems = Object.values(vulnerabilities)
  .flatMap(({ via }) => via)
  // Entries that are only a name point to another package in the list, which is checked itself.
  .filter((issue) => typeof issue === "object" && ["high", "critical"].includes(issue.severity));
const serious = problems.filter(({ name }) => !(name in ACCEPTED));

for (const { name, title, url } of serious) console.error(`${name}: ${title} (${url})`);
console.log(`${serious.length} serious problems, ${problems.length - serious.length} accepted.`);
process.exit(serious.length > 0 ? 1 : 0);
