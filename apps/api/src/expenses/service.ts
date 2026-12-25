import { randomUUID } from "node:crypto";
import { RECEIPT_UPLOADED, type ReceiptUploaded } from "@receiptflow/events";
import { db } from "../db.js";
import { conflict, notFound } from "../errors.js";
import { ExpenseStatus, type Prisma } from "../generated/prisma/client.js";
import { wakeOutbox } from "../messaging/outbox.js";
import { ownExpense } from "./access.js";
import { detailColumns, toDetails } from "./details.js";
import { files } from "./files.js";
import { prepareInHelper } from "./receiptHelper.js";

const DELETABLE: ExpenseStatus[] = [ExpenseStatus.PROCESSING, ExpenseStatus.NEEDS_REVIEW];
const PROCESSING_LIMIT = "5 minutes";

export const expenseColumns = {
  id: true,
  status: true,
  createdAt: true,
  receipt: { select: { mimeType: true, pageCount: true } },
  ...detailColumns,
} satisfies Prisma.ExpenseSelect;

type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof expenseColumns }>;
export const toExpense = <Row extends ExpenseRow>(row: Row) => ({ ...row, ...toDetails(row) });

export const createExpense = async (employeeId: string, file: Buffer) => {
  const receipt = await prepareInHelper(file);
  const fileKey = `receipts/${randomUUID()}.${receipt.extension}`;

  try {
    await files.save(fileKey, receipt.data);
    // The expense and its event are saved together, so there is never one without the other.
    const expense = await db.$transaction(async (tx) => {
      const { hash: fileHash, mimeType, pageCount } = receipt;
      const created = await tx.expense.create({
        data: {
          employeeId,
          receipt: { create: { fileKey, fileHash, mimeType, pageCount } },
          history: { create: { actorId: employeeId, action: "UPLOADED" } },
        },
      });
      const event: ReceiptUploaded = {
        eventId: randomUUID(),
        type: RECEIPT_UPLOADED,
        occurredAt: created.createdAt.toISOString(),
        expenseId: created.id,
        data: { fileKey, mimeType, pageCount },
      };
      await tx.outboxEvent.create({
        data: { eventId: event.eventId, topic: event.type, key: created.id, payload: event },
      });
      return created;
    });
    wakeOutbox();
    return expense;
  } catch (error) {
    await files.remove(fileKey);
    throw error;
  }
};

export const deleteExpense = async (id: string, employeeId: string) => {
  const fileKey = await db.$transaction(async (tx) => {
    const expense = await tx.expense.findFirst({
      where: ownExpense(id, employeeId),
      include: { receipt: true },
    });
    if (!expense) throw notFound("This expense");

    // The status is checked again here, because it may have changed since the line above.
    const { count } = await tx.expense.updateMany({
      where: { id, status: { in: DELETABLE } },
      data: { status: ExpenseStatus.DELETED },
    });
    if (count === 0) throw conflict("This expense has already been submitted, so it cannot be deleted.");
    await tx.auditEntry.create({ data: { expenseId: id, actorId: employeeId, action: "DELETED" } });
    return expense.receipt?.fileKey;
  });
  if (fileKey) await files.remove(fileKey);
};

// If nothing has read the receipt by now, the employee can type the details instead of waiting.
export const releaseStuckExpenses = () => db.$executeRaw`
  WITH released AS (
    UPDATE expenses SET status = 'NEEDS_REVIEW'
    WHERE status = 'PROCESSING' AND created_at < now() - ${PROCESSING_LIMIT}::interval
    RETURNING id
  )
  INSERT INTO audit_log (id, expense_id, action)
  SELECT gen_random_uuid(), id, 'READING_TIMED_OUT' FROM released`;

/** Deletes the private copies of visitors who started the demo more than a day ago. */
export const removeOldDemos = () => db.$executeRaw`SELECT remove_old_demos()`;
