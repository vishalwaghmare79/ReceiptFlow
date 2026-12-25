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

test("amounts keep every paisa, however the receipt writes them", () => {
  const read = (total: string, currency = "INR") => clean({ ...empty, currency, total }).total;
  const right = {
    "1180": "1180.00",
    "0.07": "0.07",
    "007.10": "7.10",
    "12,50": "12.50",
    "1,180.50": "1180.50",
    "1.180,50": "1180.50",
    "57.000": "57000.00",
    "1.565.938": "1565938.00",
    "1,18,000": "118000.00",
    "1,18,000.5": "118000.50",
    "12 500": "12500.00",
  };
  for (const [printed, meant] of Object.entries(right)) expect(read(printed), printed).toBe(meant);

  for (const unclear of [
    "0.500",
    "1.180.50",
    "1,2345",
    "12.3456",
    "1,18,00",
    "12,34,567,8",
    ".50",
    "1.",
    "999999999",
  ]) {
    expect(read(unclear), unclear).toBeNull();
  }
  // A Kuwaiti dinar has a thousand parts, so this could be either amount.
  expect(read("1.250", "KWD")).toBeNull();
  expect(read("1.25", "KWD")).toBe("1.25");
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
