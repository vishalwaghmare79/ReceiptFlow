// Starts everything on one small server, in order, and stops it all when the monthly time limit is reached.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const DATA = "/data";
const POSTGRES_DATA = `${DATA}/postgres`;
const KAFKA_DATA = `${DATA}/kafka`;
const FILES = `${DATA}/files`;
const AWAKE_FILE = `${DATA}/awake.json`;
const POSTGRES_BIN = "/usr/libexec/postgresql17";
const KAFKA = "/opt/kafka";
const SITE = process.env.WEB_ORIGIN ?? "http://localhost:4100";

const log = (message) => console.log(JSON.stringify({ time: new Date().toISOString(), message }));

// ---- The monthly limit -------------------------------------------------------------------------------
// The hosting company has no spending cap, so this server limits itself. Each minute awake is counted on the
// disk. Past the limit it stops, and every later start stops again at once, until the next month.
const LIMIT_MINUTES = Number(process.env.MAX_HOURS_PER_MONTH ?? 50) * 60;
if (!(LIMIT_MINUTES > 0)) throw new Error("MAX_HOURS_PER_MONTH must be a number above zero");

const readAwake = () => {
  const month = new Date().toISOString().slice(0, 7);
  if (!existsSync(AWAKE_FILE)) return { month, minutes: 0 };
  const saved = JSON.parse(readFileSync(AWAKE_FILE, "utf8"));
  return saved.month === month ? saved : { month, minutes: 0 };
};
/** Adds one minute, and returns whether there is time left. */
const countMinute = () => {
  const awake = readAwake();
  if (awake.minutes >= LIMIT_MINUTES) return false;
  writeFileSync(`${AWAKE_FILE}.new`, JSON.stringify({ month: awake.month, minutes: awake.minutes + 1 }));
  renameSync(`${AWAKE_FILE}.new`, AWAKE_FILE);
  return true;
};

mkdirSync(DATA, { recursive: true });
// The first minute is counted before anything starts, so starting again and again counts too.
if (!countMinute()) {
  log(`The limit of ${LIMIT_MINUTES / 60} hours for this month is used up. Stopping until next month.`);
  process.exit(0);
}

// ---- Running programs --------------------------------------------------------------------------------
const idsOf = (name) => {
  const line = readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .find((entry) => entry.startsWith(`${name}:`));
  const [, , uid, gid] = line.split(":");
  return { uid: Number(uid), gid: Number(gid) };
};
const USERS = {
  postgres: idsOf("postgres"),
  kafka: idsOf("appuser"),
  api: idsOf("api"),
  worker: idsOf("worker"),
};
const BASE_ENV = { PATH: process.env.PATH, HOME: "/tmp", NODE_ENV: "production" };

/** Runs a command to the end. */
const run = (user, command, args, { env = {}, input } = {}) => {
  const result = spawnSync(command, args, {
    ...USERS[user],
    env: { ...BASE_ENV, ...env },
    input,
    encoding: "utf8",
    cwd: "/tmp",
  });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr || result.error}`);
  return result.stdout;
};

const running = [];
let stopping = false;

/** Starts a program that keeps running. If one stops by itself, everything stops, and the host restarts it. */
const start = (name, user, command, args, { env = {}, cwd = "/tmp", stopSignal = "SIGTERM" } = {}) => {
  const child = spawn(command, args, { ...USERS[user], env: { ...BASE_ENV, ...env }, cwd, stdio: "inherit" });
  const ended = new Promise((resolve) => child.once("exit", resolve));
  child.once("exit", (code, signal) => {
    if (stopping) return;
    log(`${name} stopped by itself (${signal ?? code})`);
    void stopAll(1);
  });
  running.push({ child, ended, stopSignal });
};

/** Stops in the opposite order, so the database is last. */
const stopAll = async (exitCode) => {
  if (stopping) return;
  stopping = true;
  for (const { child, ended, stopSignal } of running.reverse()) {
    if (child.exitCode === null && child.signalCode === null) child.kill(stopSignal);
    await Promise.race([ended, wait(10_000).then(() => child.kill("SIGKILL"))]);
  }
  process.exit(exitCode);
};
process.on("SIGTERM", () => void stopAll(0));
process.on("SIGINT", () => void stopAll(0));

// Up to three minutes, because the database repairs itself after a sudden stop.
const waitUntil = async (name, isReady) => {
  for (let attempt = 0; attempt < 720; attempt++) {
    if (stopping) throw new Error("the server is stopping");
    if (await isReady()) return;
    await wait(250);
  }
  throw new Error(`${name} did not start`);
};
// An open port is not enough: PostgreSQL refuses connections while it is still starting.
const postgresIsReady = () => spawnSync("pg_isready", ["-q", "-h", "127.0.0.1"]).status === 0;
const apiIsReady = () =>
  fetch("http://127.0.0.1:4100/health").then(
    (response) => response.ok,
    () => false,
  );

const makeFolder = (path, { uid, gid }, mode) => {
  mkdirSync(path, { recursive: true });
  chownSync(path, uid, gid);
  chmodSync(path, mode);
};

// ---- PostgreSQL --------------------------------------------------------------------------------------
// New passwords every time. They never leave this server, so there is nothing to store or leak.
const ownerPassword = randomBytes(24).toString("hex");
const appPassword = randomBytes(24).toString("hex");
const databaseUrl = (user, password) => `postgresql://${user}:${password}@127.0.0.1:5432/receiptflow`;

const startPostgres = async () => {
  makeFolder(POSTGRES_DATA, USERS.postgres, 0o700);
  makeFolder("/run/postgresql", USERS.postgres, 0o775);
  const isNew = !existsSync(`${POSTGRES_DATA}/PG_VERSION`);
  if (isNew) {
    log("Creating the database");
    run("postgres", `${POSTGRES_BIN}/initdb`, [
      "-D",
      POSTGRES_DATA,
      "-U",
      "postgres",
      "--encoding=UTF8",
      "--locale=C.UTF-8",
      // The socket is only for the postgres system user. Everyone else needs a password.
      "--auth-local=peer",
      "--auth-host=scram-sha-256",
    ]);
  }
  start(
    "PostgreSQL",
    "postgres",
    `${POSTGRES_BIN}/postgres`,
    [
      "-D",
      POSTGRES_DATA,
      "-c",
      "listen_addresses=127.0.0.1",
      "-c",
      "shared_buffers=32MB",
      "-c",
      "max_connections=30",
      "-c",
      "max_wal_size=128MB",
      "-c",
      "min_wal_size=32MB",
      // Finishes current work and closes connections, instead of waiting for them.
    ],
    { stopSignal: "SIGINT" },
  );
  await waitUntil("PostgreSQL", postgresIsReady);

  const sql = (database, text) =>
    run("postgres", "psql", ["-X", "-v", "ON_ERROR_STOP=1", "-d", database, "-At"], { input: text });
  if (isNew || sql("postgres", "SELECT 1 FROM pg_database WHERE datname = 'receiptflow'").trim() !== "1") {
    sql("postgres", "CREATE ROLE receiptflow LOGIN; CREATE ROLE receiptflow_app LOGIN;");
    sql("postgres", "CREATE DATABASE receiptflow OWNER receiptflow;");
  }
  sql(
    "postgres",
    `ALTER ROLE receiptflow PASSWORD '${ownerPassword}'; ALTER ROLE receiptflow_app PASSWORD '${appPassword}';`,
  );
};

// ---- Kafka -------------------------------------------------------------------------------------------
const startKafka = () => {
  makeFolder(KAFKA_DATA, USERS.kafka, 0o700);
  const env = {
    JAVA_HOME: process.env.JAVA_HOME,
    KAFKA_HEAP_OPTS: "-Xms96m -Xmx256m",
    KAFKA_JVM_PERFORMANCE_OPTS: "-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xshare:auto",
    // Kafka otherwise opens a port for monitoring tools, which nothing here uses.
    KAFKA_JMX_OPTS: "-XX:+DisableAttachMechanism",
    LOG_DIR: "/tmp/kafka-logs",
    KAFKA_LOG4J_OPTS: `-Dlog4j2.configurationFile=${KAFKA}/config/tools-log4j2.yaml`,
  };
  if (readdirSync(KAFKA_DATA).length === 0) {
    log("Preparing Kafka's storage");
    const id = randomBytes(16).toString("base64url");
    run(
      "kafka",
      `${KAFKA}/bin/kafka-storage.sh`,
      ["format", "-t", id, "-c", "/app/deploy/kafka.properties"],
      { env },
    );
  }
  start("Kafka", "kafka", `${KAFKA}/bin/kafka-server-start.sh`, ["/app/deploy/kafka.properties"], { env });
};

// ---- The app -----------------------------------------------------------------------------------------
const startApp = async () => {
  // Files made by one service can be used by the other, and by nobody else.
  process.umask(0o007);
  makeFolder(FILES, USERS.api, 0o2770);

  const apiEnv = { DATABASE_URL: databaseUrl("receiptflow_app", appPassword) };
  const shared = { KAFKA_BROKERS: "127.0.0.1:9094", STORAGE_DIR: FILES };
  const prepare = (script, env) => run("api", "node", [`/app/apps/api/dist/${script}.js`], { env });
  process.stdout.write(prepare("migrate", { DATABASE_OWNER_URL: databaseUrl("receiptflow", ownerPassword) }));
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
    process.stdout.write(prepare("firstAdmin", { ...apiEnv, ADMIN_EMAIL, ADMIN_PASSWORD }));
  }

  start("API", "api", "node", ["--max-old-space-size=160", "/app/apps/api/dist/server.js"], {
    env: {
      ...apiEnv,
      ...shared,
      API_PORT: "4100",
      WEB_ORIGIN: SITE,
      WEB_DIR: "/app/apps/web/dist",
      TRUST_PROXY: "1",
      DEMO: process.env.DEMO ?? "off",
    },
  });
  // The worker gets the AI key and nothing about the database.
  const ai = Object.fromEntries(
    Object.entries(process.env).filter(([name, value]) => name.startsWith("AI_") && value),
  );
  start("AI worker", "worker", "node", ["--max-old-space-size=128", "/app/apps/ai-worker/dist/server.js"], {
    env: { ...ai, ...shared },
  });
  await waitUntil("The API", apiIsReady);
};

try {
  // Kafka is slower and nothing waits for it: uploads are kept in the database until it is ready.
  startKafka();
  await startPostgres();
  await startApp();
  log(`Ready. ${readAwake().minutes} of ${LIMIT_MINUTES} minutes used this month.`);
} catch (error) {
  log(`Could not start: ${error.message}`);
  await stopAll(1);
}

setInterval(() => {
  if (countMinute()) return;
  log("The monthly time limit was reached. Stopping until next month.");
  void stopAll(0);
}, 60_000);
