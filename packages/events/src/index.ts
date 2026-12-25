// The events that services send each other. Changing one in a way that breaks readers needs a new version.
import { z } from "zod";

export const RECEIPT_UPLOADED = "receipt.uploaded.v1";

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
    mimeType: z.enum(["image/jpeg", "application/pdf"]),
    pageCount: z.int().min(1),
  }),
});
export type ReceiptUploaded = z.infer<typeof receiptUploaded>;

export const TOPICS = [RECEIPT_UPLOADED];
