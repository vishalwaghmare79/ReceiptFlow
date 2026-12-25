import { randomUUID } from "node:crypto";
import {
  RECEIPT_EXTRACTED,
  RECEIPT_UPLOADED_DLQ,
  receiptExtracted,
  receiptUploaded,
  type DeadLetter,
  type ReceiptExtracted,
  type ReceiptUploaded,
} from "@receiptflow/events";
import type { FileStore, Message } from "@receiptflow/platform";
import { PermanentError, type Reading } from "./readReceipt.js";

export interface Tools {
  files: FileStore;
  /** Null when no AI key is set. */
  read: ((file: Buffer, mimeType: string) => Promise<Reading>) | null;
  send: (message: Message) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  log: { info: (details: object, text: string) => void; warn: (details: object, text: string) => void };
}

// One wait between each attempt, so three attempts in all.
const WAITS_MS = [5_000, 20_000];

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const readWithRetries = async ({ read, wait, log }: Tools, file: Buffer, event: ReceiptUploaded) => {
  if (!read) throw new PermanentError("No AI key is set");
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(file, event.data.mimeType);
    } catch (error) {
      const pause = WAITS_MS[attempt];
      if (error instanceof PermanentError || pause === undefined) throw error;
      log.warn(
        { expenseId: event.expenseId, reason: (error as Error).message },
        "Reading failed. Trying again",
      );
      await wait(pause);
    }
  }
};

export const createUploadHandler = (tools: Tools) => {
  const { files, send, log } = tools;

  const sendDeadLetter = (message: Message, error: string) => {
    const letter: DeadLetter = {
      eventId: randomUUID(),
      failedAt: new Date().toISOString(),
      topic: message.topic,
      error,
      event: parseJson(message.value),
    };
    return send({ topic: RECEIPT_UPLOADED_DLQ, key: message.key, value: JSON.stringify(letter) });
  };
  const sendResult = (event: ReceiptExtracted) =>
    send({ topic: RECEIPT_EXTRACTED, key: event.expenseId, value: JSON.stringify(event) });

  // An error thrown from here, such as Kafka being down, means the message comes again.
  return async (message: Message) => {
    const parsed = receiptUploaded.safeParse(parseJson(message.value));
    if (!parsed.success) {
      log.warn({ key: message.key }, "An event could not be understood");
      return sendDeadLetter(message, "The event could not be understood");
    }
    const event = parsed.data;

    // Kafka can deliver an event twice. The saved result is sent again, so the AI is never paid twice.
    const resultKey = `results/${event.eventId}.json`;
    const saved = await files.read(resultKey);
    if (saved) return sendResult(receiptExtracted.parse(JSON.parse(saved.toString())));

    const file = await files.read(event.data.fileKey);
    if (!file) {
      log.info({ expenseId: event.expenseId }, "The receipt was deleted before it was read");
      return undefined;
    }

    const makeResult = (data: ReceiptExtracted["data"]): ReceiptExtracted => ({
      eventId: randomUUID(),
      type: RECEIPT_EXTRACTED,
      occurredAt: new Date().toISOString(),
      expenseId: event.expenseId,
      data,
    });

    const started = performance.now();
    let result: ReceiptExtracted;
    try {
      const reading = await readWithRetries(tools, file, event);
      const durationMs = Math.round(performance.now() - started);
      result = makeResult({ status: "ok", ...reading, durationMs });
    } catch (error) {
      const reason = (error as Error).message;
      log.warn({ expenseId: event.expenseId, reason }, "The receipt could not be read");
      // The employee can type the details, and an admin can see what failed and try again.
      await sendResult(makeResult({ status: "failed", error: reason }));
      return sendDeadLetter(message, reason);
    }
    await files.replace(resultKey, Buffer.from(JSON.stringify(result)));
    return sendResult(result);
  };
};
