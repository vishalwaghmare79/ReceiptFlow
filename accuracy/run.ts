// Reads the test receipts with the same code as the app, and saves every answer.
//   npm run accuracy -- practice    20 receipts for improving the instructions
//   npm run accuracy -- score       50 receipts that are only used for the published score
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import type { ReceiptFields } from "@receiptflow/events";
import { createModel } from "../apps/ai-worker/src/model.js";
import { PermanentError, readReceipt, type Reading } from "../apps/ai-worker/src/readReceipt.js";
import { readSettings } from "../apps/ai-worker/src/settings.js";
import { prepareReceipt } from "../apps/api/src/expenses/prepareReceipt.js";

export interface Answer {
  id: string;
  set: "practice" | "score";
  total: number | null;
  tax: number | null;
  /** Fields that cannot be judged fairly on this receipt. */
  skip?: (keyof ReceiptFields)[];
}
export type Saved = Record<string, Reading & { milliseconds: number }>;

// Free plans allow only a few requests a minute.
const PAUSE_MS = 5_000;
const WAIT_AFTER_ERROR_MS = 65_000;
const ATTEMPTS = 3;

const set = process.argv[2];
if (set !== "practice" && set !== "score") throw new Error("Say which set to read: practice or score");
const settings = readSettings();
const model = createModel(settings);
if (!model) throw new Error("Set AI_API_KEY in .env first");

const readJson = <T>(name: string) => JSON.parse(readFileSync(`${import.meta.dirname}/${name}`, "utf8")) as T;
const answers = readJson<Answer[]>("answers.json").filter((answer) => answer.set === set);
const folder = `${import.meta.dirname}/results`;
const name = `${settings.AI_MODEL.replaceAll(/[^\w.-]/g, "-")}-${set}.json`;
mkdirSync(folder, { recursive: true });
// Continues where it stopped, because a free plan can run out for the day.
const saved: Saved = existsSync(`${folder}/${name}`) ? readJson<Saved>(`results/${name}`) : {};

const readOnce = async (id: string) => {
  const picture = await prepareReceipt(readFileSync(`${import.meta.dirname}/data/receipts/${id}.png`));
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    try {
      const reading = await readReceipt(model, picture.data, picture.mimeType);
      return { ...reading, milliseconds: Math.round(performance.now() - started) };
    } catch (error) {
      if (error instanceof PermanentError || attempt === ATTEMPTS) throw error;
      console.log(`${id}: ${(error as Error).message}. Trying again in a minute.`);
      await wait(WAIT_AFTER_ERROR_MS);
    }
  }
};

for (const { id } of answers) {
  if (saved[id]) continue;
  saved[id] = await readOnce(id);
  writeFileSync(`${folder}/${name}`, `${JSON.stringify(saved, null, 2)}\n`);
  console.log(`${id} read in ${saved[id].milliseconds} ms`);
  await wait(PAUSE_MS);
}
console.log(`Finished: ${answers.length} receipts in results/${name}`);
