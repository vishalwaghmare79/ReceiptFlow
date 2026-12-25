import sharp from "sharp";
import { expect, test } from "vitest";
import { helperId, prepareInHelper } from "../src/expenses/receiptHelper.js";

const picture = () =>
  sharp({ create: { width: 60, height: 90, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();

test("files are handled one after another, each with its own answer", async () => {
  const file = await picture();
  const results = await Promise.allSettled([
    prepareInHelper(file),
    prepareInHelper(Buffer.from("not a picture")),
    prepareInHelper(file),
  ]);
  expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
});

test("when the helper crashes, the API survives and the file is opened by a new helper", async () => {
  const file = await picture();
  await prepareInHelper(file);
  const first = helperId();
  if (!first) throw new Error("The helper is not running");
  process.kill(first, "SIGKILL");
  await expect(prepareInHelper(file)).resolves.toMatchObject({ mimeType: "image/jpeg" });
  expect(helperId()).not.toBe(first);
});

test("a file that crashes the helper every time is refused with a clear message", async () => {
  const kill = () => {
    const id = helperId();
    try {
      if (id) process.kill(id, "SIGKILL");
    } catch {
      // It has already stopped.
    }
  };
  const file = await picture();
  kill();
  // A new helper needs far longer than this to start, so it never finishes a file.
  const killing = setInterval(kill, 5);
  try {
    await expect(prepareInHelper(file)).rejects.toThrow(/could not be opened/);
  } finally {
    clearInterval(killing);
  }
  await expect(prepareInHelper(file)).resolves.toMatchObject({ pageCount: 1 });
});
