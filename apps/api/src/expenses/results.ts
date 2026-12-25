// Handles what the AI worker sends back.
import {
  deadLetter,
  RECEIPT_EXTRACTED,
  RECEIPT_UPLOADED_DLQ,
  receiptExtracted,
  type ReceiptExtracted,
  type ReceiptFields,
} from "@receiptflow/events";
import type { Message } from "@receiptflow/platform";
import { db } from "../db.js";
import { PREPARED } from "../demo/limits.js";
import { ExpenseStatus, ExtractionStatus } from "../generated/prisma/client.js";
import { logger } from "../logger.js";
import { files } from "./files.js";

export const RESULT_TOPICS = [RECEIPT_EXTRACTED, RECEIPT_UPLOADED_DLQ];

// "1180.00" becomes 118000. Working on the text avoids the small errors of decimal numbers.
const toMinor = (amount: string | null) => (amount === null ? null : BigInt(amount.replace(".", "")));

const toColumns = ({ total, tax, purchasedOn, ...rest }: ReceiptFields) => ({
  ...rest,
  purchasedOn: purchasedOn === null ? null : new Date(purchasedOn),
  totalMinor: toMinor(total),
  taxMinor: toMinor(tax),
});

const saveReading = ({ eventId, expenseId, data }: ReceiptExtracted) =>
  db.$transaction(async (tx) => {
    const { count: isNew } = await tx.inboxEvent.createMany({ data: { eventId }, skipDuplicates: true });
    if (!isNew) return;
    if (!(await tx.expense.findUnique({ where: { id: expenseId }, select: { id: true } }))) {
      logger.warn({ expenseId }, "A result arrived for an expense that does not exist");
      return;
    }

    if (data.status === "failed") {
      await tx.extraction.create({
        data: { expenseId, eventId, status: ExtractionStatus.FAILED, error: data.error },
      });
      const { count } = await tx.expense.updateMany({
        where: { id: expenseId, status: ExpenseStatus.PROCESSING },
        data: { status: ExpenseStatus.NEEDS_REVIEW },
      });
      if (count) await tx.auditEntry.create({ data: { expenseId, action: "READING_FAILED" } });
      return;
    }

    const { model, fields, inputTokens, outputTokens, durationMs } = data;
    await tx.extraction.create({
      data: {
        expenseId,
        eventId,
        status: ExtractionStatus.OK,
        model,
        fields,
        inputTokens,
        outputTokens,
        durationMs,
      },
    });
    // A late result still helps, but never replaces what the employee has saved.
    const { count } = await tx.expense.updateMany({
      where: {
        id: expenseId,
        editedAt: null,
        status: { in: [ExpenseStatus.PROCESSING, ExpenseStatus.NEEDS_REVIEW] },
      },
      data: { status: ExpenseStatus.NEEDS_REVIEW, ...toColumns(fields) },
    });
    if (count) await tx.auditEntry.create({ data: { expenseId, action: "READ", after: fields } });
  });

const saveFailedJob = (value: unknown) => {
  const { eventId: id, topic, event, error, failedAt } = deadLetter.parse(value);
  return db.failedJob.createMany({
    data: { id, topic, event: event ?? "nothing", error, failedAt },
    skipDuplicates: true,
  });
};

// Throwing here makes Kafka send the message again, which is right when the database is down. A message that
// makes no sense would come back forever, so that one is logged and skipped.
export const handleResult = async ({ topic, key, value }: Message) => {
  let content: unknown;
  try {
    content = JSON.parse(value);
    if (topic === RECEIPT_EXTRACTED) receiptExtracted.parse(content);
    else deadLetter.parse(content);
  } catch (error) {
    logger.error({ topic, key, reason: (error as Error).name }, "A result could not be understood");
    return;
  }
  if (topic === RECEIPT_EXTRACTED) {
    const event = receiptExtracted.parse(content);
    await saveReading(event);
    // A prepared result is not needed again, and demos must not fill the disk.
    if (event.data.status === "ok" && event.data.model === PREPARED) {
      await files.remove(`results/${event.eventId}.json`);
    }
  } else await saveFailedJob(content);
};
