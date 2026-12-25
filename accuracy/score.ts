// Compares saved answers with the correct ones.  npm run accuracy:score -- results/<file>.json
import { readFileSync } from "node:fs";
import type { Answer, Saved } from "./run.js";

const file = process.argv[2];
if (!file) throw new Error("Say which results to score");
const readJson = <T>(name: string) => JSON.parse(readFileSync(`${import.meta.dirname}/${name}`, "utf8")) as T;
const saved = readJson<Saved>(file);
const answers = readJson<Answer[]>("answers.json").filter(({ id }) => id in saved);

type Outcome = "correct" | "wrong" | "empty" | "filled in";
const judge = (read: string | null, right: number | null): Outcome => {
  // A tax of zero says the same as no tax.
  const value = read === null || Number(read) === 0 ? null : Number(read);
  if (right === null) return value === null ? "correct" : "filled in";
  if (value === null) return "empty";
  return value === right ? "correct" : "wrong";
};

const counts = new Map<string, Record<Outcome, number>>();
const mistakes: string[] = [];
const add = (field: string, id: string, outcome: Outcome, details: string) => {
  const row = counts.get(field) ?? { correct: 0, wrong: 0, empty: 0, "filled in": 0 };
  row[outcome] += 1;
  counts.set(field, row);
  if (outcome !== "correct") mistakes.push(`${id} ${field}: ${outcome}, ${details}`);
};

for (const { id, total, tax, skip = [] } of answers) {
  const { fields } = saved[id]!;
  if (!skip.includes("total")) {
    add("Total", id, judge(fields.total, total), `read ${fields.total}, right ${total}`);
  }
  const taxField = tax === null ? "Tax, when none is printed" : "Tax, when printed";
  add(taxField, id, judge(fields.tax, tax), `read ${fields.tax}, right ${tax}`);
  // Every date was blurred by the dataset's authors. A few can still be made out, so a date that was filled in
  // is not always a mistake. Each one is listed below.
  if (!skip.includes("purchasedOn")) {
    const { purchasedOn } = fields;
    add("Blurred date left empty", id, purchasedOn === null ? "correct" : "filled in", `read ${purchasedOn}`);
  }
}

console.log(
  "| Field | Receipts | Correct | Wrong | Left empty | Filled in, should be empty |\n|---|---|---|---|---|---|",
);
for (const [field, { correct, wrong, empty, "filled in": extra }] of [...counts].sort()) {
  const all = correct + wrong + empty + extra;
  console.log(
    `| ${field} | ${all} | ${correct} (${Math.round((correct / all) * 100)}%) | ${wrong} | ${empty} | ${extra} |`,
  );
}
const readings = answers.map(({ id }) => saved[id]!);
const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log(`\nTypical time ${middle(readings.map((item) => item.milliseconds))} ms`);
console.log(
  `Typical tokens ${middle(readings.map((item) => item.inputTokens ?? 0))} in, ${middle(readings.map((item) => item.outputTokens ?? 0))} out`,
);
console.log(`\nMistakes:\n${mistakes.join("\n") || "none"}`);
