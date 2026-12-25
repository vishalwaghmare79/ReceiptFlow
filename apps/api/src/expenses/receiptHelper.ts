// Opens uploaded files in a separate process. Libraries that read pictures and PDFs are written for speed in
// languages where a bad file can crash them, and that must never stop the API for everyone else.
import { fork, type ChildProcess } from "node:child_process";
import { extname, join } from "node:path";
import { HttpError } from "../errors.js";
import { logger } from "../logger.js";
import type { PreparedReceipt } from "./prepareReceipt.js";

export type HelperReply = { receipt: PreparedReceipt } | { refused: string } | { failed: string };

const TIME_LIMIT_MS = 20_000;
const ATTEMPTS = 2;

// ".ts" during development and tests, ".js" once built.
const extension = extname(import.meta.filename);
const helperFile = join(import.meta.dirname, `receiptHelper.child${extension}`);

let helper: ChildProcess | undefined;

// For tests, which stop the helper on purpose.
export const helperId = () => helper?.pid;

const startHelper = () => {
  const child = fork(helperFile, {
    // Sends files as they are, instead of turning them into text first.
    serialization: "advanced",
    execArgv: extension === ".ts" ? ["--import", "tsx"] : [],
    // Only what is needed to start a program. Passwords and keys stay in the API.
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP },
  });
  // Errors while a file is open are handled in askOnce. Without this, one at any other time would stop the API.
  child.on("error", (error) => logger.warn({ err: error }, "The receipt helper had a problem"));
  child.once("exit", () => {
    if (helper === child) helper = undefined;
  });
  // An idle helper does not keep the API running when it wants to stop.
  child.unref();
  child.channel?.unref();
  return child;
};

const askOnce = (file: Buffer) =>
  new Promise<HelperReply | "crashed" | "too slow">((resolve) => {
    const child = (helper ??= startHelper());
    const finish = (result: HelperReply | "crashed" | "too slow") => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
      child.off("error", onExit);
      resolve(result);
    };
    const onMessage = (message: unknown) => finish(message as HelperReply);
    const onExit = (reason: unknown) => {
      logger.warn({ reason }, "The receipt helper stopped while opening a file");
      if (helper === child) helper = undefined;
      finish("crashed");
    };
    const timer = setTimeout(() => {
      if (helper === child) helper = undefined;
      child.kill("SIGKILL");
      finish("too slow");
    }, TIME_LIMIT_MS);
    child.on("message", onMessage);
    child.on("exit", onExit);
    child.on("error", onExit);
    child.send(file, (error) => {
      if (error) onExit(error.message);
    });
  });

const invalid = (message: string) => new HttpError(400, "INVALID_RECEIPT", message, { receipt: message });

const ask = async (file: Buffer): Promise<PreparedReceipt> => {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const reply = await askOnce(file);
    if (reply === "crashed") continue;
    if (reply === "too slow") throw invalid("This file took too long to open. Try a simpler one.");
    if ("refused" in reply) throw invalid(reply.refused);
    if ("failed" in reply) throw new Error(`The receipt helper failed: ${reply.failed}`);
    return reply.receipt;
  }
  throw invalid("This file could not be opened. Try taking the photo again.");
};

let queue: Promise<unknown> = Promise.resolve();

// One file at a time, which also limits how much memory uploads can use.
export const prepareInHelper = (file: Buffer) => {
  const result = queue.then(() => ask(file));
  queue = result.catch(() => undefined);
  return result;
};
