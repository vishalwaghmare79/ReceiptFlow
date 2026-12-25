import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deadLetter, receiptExtracted, type ReceiptUploaded } from "@receiptflow/events";
import { createFileStore, type Message } from "@receiptflow/platform";
import { beforeEach, expect, test, vi } from "vitest";
import { createUploadHandler, type Tools } from "../src/handleUpload.js";
import { PermanentError, type Reading } from "../src/readReceipt.js";

const READING: Reading = {
  model: "test-model",
  fields: {
    merchant: "City Stationers",
    purchasedOn: "2026-12-20",
    currency: "INR",
    total: "1180.00",
    tax: null,
    category: "OFFICE_SUPPLIES",
  },
  inputTokens: 100,
  outputTokens: 20,
};

let sent: Message[];
let waits: number[];
const files = createFileStore(mkdtempSync(join(tmpdir(), "receiptflow-worker-")));

beforeEach(() => {
  sent = [];
  waits = [];
});

const handlerWith = (read: Tools["read"], extra: Partial<Tools> = {}) =>
  createUploadHandler({
    files,
    read,
    send: async (message) => void sent.push(message),
    wait: async (ms) => void waits.push(ms),
    log: { info: () => undefined, warn: () => undefined },
    ...extra,
  });

const uploaded = async (withFile = true): Promise<Message> => {
  const event: ReceiptUploaded = {
    eventId: randomUUID(),
    type: "receipt.uploaded.v1",
    occurredAt: new Date().toISOString(),
    expenseId: randomUUID(),
    data: { fileKey: `receipts/${randomUUID()}.jpg`, mimeType: "image/jpeg", pageCount: 1 },
  };
  if (withFile) await files.save(event.data.fileKey, Buffer.from("picture"));
  return { topic: event.type, key: event.expenseId, value: JSON.stringify(event) };
};
const topics = () => sent.map((message) => message.topic);

test("a receipt is read once and its details are sent", async () => {
  const read = vi.fn(async () => READING);
  const message = await uploaded();
  await handlerWith(read)(message);
  expect(read).toHaveBeenCalledExactlyOnceWith(Buffer.from("picture"), "image/jpeg");
  expect(topics()).toEqual(["receipt.extracted.v1"]);
  const event = receiptExtracted.parse(JSON.parse(sent[0]!.value));
  expect(event.expenseId).toBe(message.key);
  expect(event.data).toMatchObject({ status: "ok", ...READING });
});

test("if the same event comes twice, the AI is used once and the same answer is sent", async () => {
  const read = vi.fn(async () => READING);
  const message = await uploaded();
  await handlerWith(read)(message);
  await handlerWith(read)(message);
  expect(read).toHaveBeenCalledTimes(1);
  const [first, second] = sent.map(({ value }) => receiptExtracted.parse(JSON.parse(value)));
  expect(second).toEqual(first);
});

test("if Kafka fails after reading, the next try sends the answer without using the AI again", async () => {
  const read = vi.fn(async () => READING);
  const message = await uploaded();
  const broken = handlerWith(read, { send: () => Promise.reject(new Error("Kafka is down")) });
  await expect(broken(message)).rejects.toThrow("Kafka is down");
  await handlerWith(read)(message);
  expect(read).toHaveBeenCalledTimes(1);
  expect(topics()).toEqual(["receipt.extracted.v1"]);
});

test("a short problem is tried again after a wait", async () => {
  const read = vi
    .fn<NonNullable<Tools["read"]>>()
    .mockRejectedValueOnce(new Error("busy"))
    .mockResolvedValue(READING);
  await handlerWith(read)(await uploaded());
  expect(waits).toEqual([5_000]);
  expect(receiptExtracted.parse(JSON.parse(sent[0]!.value)).data.status).toBe("ok");
});

test("after three failures the employee is told and the event is kept for an admin", async () => {
  const read = vi.fn(() => Promise.reject(new Error("busy")));
  const message = await uploaded();
  await handlerWith(read)(message);
  expect(read).toHaveBeenCalledTimes(3);
  expect(waits).toEqual([5_000, 20_000]);
  expect(topics()).toEqual(["receipt.extracted.v1", "receipt.uploaded.dlq.v1"]);
  expect(receiptExtracted.parse(JSON.parse(sent[0]!.value)).data).toEqual({
    status: "failed",
    error: "busy",
  });
  const letter = deadLetter.parse(JSON.parse(sent[1]!.value));
  expect(letter).toMatchObject({ topic: message.topic, error: "busy", event: JSON.parse(message.value) });
});

test("a wrong or missing key fails at once, without waiting", async () => {
  const read = vi.fn(() => Promise.reject(new PermanentError("The AI key was refused")));
  await handlerWith(read)(await uploaded());
  await handlerWith(null)(await uploaded());
  expect(read).toHaveBeenCalledTimes(1);
  expect(waits).toEqual([]);
  expect(topics().filter((topic) => topic.includes("dlq"))).toHaveLength(2);
  expect(sent[2]!.value).toMatch(/No AI key is set/);
});

test("a receipt deleted before it was read is skipped", async () => {
  const read = vi.fn(async () => READING);
  await handlerWith(read)(await uploaded(false));
  expect(read).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
});

test("an event that makes no sense is set aside instead of stopping the queue", async () => {
  for (const value of ["not json", "{}", '{"type":"receipt.uploaded.v1"}']) {
    await handlerWith(async () => READING)({ topic: "receipt.uploaded.v1", key: "k", value });
  }
  expect(topics()).toEqual(Array(3).fill("receipt.uploaded.dlq.v1"));
  expect(deadLetter.parse(JSON.parse(sent[0]!.value)).event).toBe("not json");
});
