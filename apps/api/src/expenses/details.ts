import { z } from "zod";
import { db } from "../db.js";
import { conflict, notFound } from "../errors.js";
import { Category, ExpenseStatus } from "../generated/prisma/client.js";
import { ownExpense } from "./service.js";

const LARGEST_AMOUNT = 9_999_999_999;
const currencies = new Set(Intl.supportedValuesOf("currency"));

// Empty is allowed while reviewing. Submitting will need the important ones.
export const detailsBody = z.object({
  merchant: z.string().trim().min(1).max(200, "Use at most 200 characters.").nullable(),
  purchasedOn: z.iso.date("Enter a valid date.").nullable(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => currencies.has(code), "Enter a currency code such as INR.")
    .nullable(),
  totalMinor: z
    .int()
    .min(1, "Enter an amount above zero.")
    .max(LARGEST_AMOUNT, "This is too large.")
    .nullable(),
  taxMinor: z.int().min(0).max(LARGEST_AMOUNT, "This is too large.").nullable(),
  category: z.enum(Category).nullable(),
});
export type Details = z.infer<typeof detailsBody>;

interface DetailColumns {
  merchant: string | null;
  purchasedOn: Date | null;
  currency: string | null;
  totalMinor: bigint | null;
  taxMinor: bigint | null;
  category: Category | null;
}

export const detailColumns = {
  merchant: true,
  purchasedOn: true,
  currency: true,
  totalMinor: true,
  taxMinor: true,
  category: true,
} as const;

/** Database types turned into ones that JSON can hold. */
export const toDetails = (row: DetailColumns): Details => ({
  merchant: row.merchant,
  purchasedOn: row.purchasedOn?.toISOString().slice(0, 10) ?? null,
  currency: row.currency,
  totalMinor: row.totalMinor === null ? null : Number(row.totalMinor),
  taxMinor: row.taxMinor === null ? null : Number(row.taxMinor),
  category: row.category,
});

export const saveDetails = (id: string, employeeId: string, details: Details) =>
  db.$transaction(async (tx) => {
    const current = await tx.expense.findFirst({ where: ownExpense(id, employeeId), select: detailColumns });
    if (!current) throw notFound("This expense");

    // The status is part of the condition, because it may change at the same moment.
    const { count } = await tx.expense.updateMany({
      where: { id, status: ExpenseStatus.NEEDS_REVIEW },
      data: {
        ...details,
        purchasedOn: details.purchasedOn && new Date(details.purchasedOn),
        editedAt: new Date(),
      },
    });
    if (count === 0) throw conflict("The details can only be changed while the expense needs your review.");

    const before = toDetails(current);
    const changed = (Object.keys(details) as (keyof Details)[]).filter(
      (name) => before[name] !== details[name],
    );
    if (changed.length === 0) return;
    const pick = (from: Details) => Object.fromEntries(changed.map((name) => [name, from[name]]));
    await tx.auditEntry.create({
      data: {
        expenseId: id,
        actorId: employeeId,
        action: "EDITED",
        before: pick(before),
        after: pick(details),
      },
    });
  });
