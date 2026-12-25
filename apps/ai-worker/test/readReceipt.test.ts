import { MockLanguageModelV4 } from "ai/test";
import { expect, test } from "vitest";
import { clean, readReceipt } from "../src/readReceipt.js";

const empty = { merchant: null, purchasedOn: null, currency: null, total: null, tax: null, category: null };

test("anything that is not exactly right becomes empty instead of wrong", () => {
  const bad = {
    merchant: "   ",
    purchasedOn: "20/12/2026",
    currency: "Rupees",
    total: "about 1200",
    tax: "-5",
    category: null,
  };
  expect(clean(bad)).toEqual(empty);
  expect(clean({ ...bad, purchasedOn: "2026-02-30" }).purchasedOn).toBeNull();
  expect(clean({ ...bad, merchant: "x".repeat(201) }).merchant).toBeNull();
  expect(clean({ ...bad, total: "999999999" }).total).toBeNull();
});

test("amounts keep every paisa", () => {
  const total = (value: string) => clean({ ...empty, total: value }).total;
  expect(["1,18,000.5", "0.07", "1180", "007.10", "1.005"].map(total)).toEqual([
    "118000.50",
    "0.07",
    "1180.00",
    "7.10",
    null,
  ]);
});

test("a reply in the wrong form is an error that can be tried again", async () => {
  for (const text of ["not json", '{"merchant":5}', ""]) {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      },
    });
    await expect(readReceipt(model, Buffer.from("x"), "image/jpeg")).rejects.toThrow(/expected form/);
  }
});
