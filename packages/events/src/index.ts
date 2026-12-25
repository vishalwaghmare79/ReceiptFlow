// The events that services send each other. Changing one in a way that breaks readers needs a new version.
import { z } from "zod";

export const RECEIPT_UPLOADED = "receipt.uploaded.v1";
export const RECEIPT_EXTRACTED = "receipt.extracted.v1";
// The dead-letter topic: receipts that could not be read after every attempt.
export const RECEIPT_UPLOADED_DLQ = "receipt.uploaded.dlq.v1";

export const TOPICS = [RECEIPT_UPLOADED, RECEIPT_EXTRACTED, RECEIPT_UPLOADED_DLQ];

export const CATEGORIES = ["TRAVEL", "MEALS", "LODGING", "OFFICE_SUPPLIES", "SOFTWARE", "OTHER"] as const;

const envelope = {
  eventId: z.uuid(),
  occurredAt: z.iso.datetime(),
  expenseId: z.uuid(),
};

export const receiptUploaded = z.object({
  ...envelope,
  type: z.literal(RECEIPT_UPLOADED),
  data: z.object({
    fileKey: z.string(),
    // The last one is only for demo receipts, which already have a saved result.
    mimeType: z.enum(["image/jpeg", "application/pdf", "image/svg+xml"]),
    pageCount: z.int().min(1),
  }),
});
export type ReceiptUploaded = z.infer<typeof receiptUploaded>;

// Null means it could not be read. Amounts are text, such as "1180.00", so no digits are lost on the way.
export const amountPattern = /^\d{1,8}\.\d{2}$/;
export const receiptFields = z.object({
  merchant: z.string().min(1).max(200).nullable(),
  purchasedOn: z.iso.date().nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  total: z.string().regex(amountPattern).nullable(),
  tax: z.string().regex(amountPattern).nullable(),
  category: z.enum(CATEGORIES).nullable(),
});
export type ReceiptFields = z.infer<typeof receiptFields>;

export const receiptExtracted = z.object({
  ...envelope,
  type: z.literal(RECEIPT_EXTRACTED),
  data: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      model: z.string(),
      fields: receiptFields,
      inputTokens: z.int().nullable(),
      outputTokens: z.int().nullable(),
      durationMs: z.int(),
    }),
    z.object({ status: z.literal("failed"), error: z.string() }),
  ]),
});
export type ReceiptExtracted = z.infer<typeof receiptExtracted>;

export const deadLetter = z.object({
  eventId: z.uuid(),
  failedAt: z.iso.datetime(),
  topic: z.string(),
  error: z.string(),
  // Kept exactly as it arrived, because being unreadable can be the reason it is here.
  event: z.unknown(),
});
export type DeadLetter = z.infer<typeof deadLetter>;
