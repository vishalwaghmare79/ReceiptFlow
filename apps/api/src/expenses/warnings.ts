// Things a manager should look at. They never decide anything by themselves.
import { z } from "zod";
import type { SessionUser } from "../auth/session.js";
import { db } from "../db.js";
import { DEMO_LIMITS } from "../demo/limits.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { CompleteDetails } from "./approvals.js";
import { SENT_TO_MANAGER, visibleTo } from "./access.js";

// Spending limits are set in this currency, and "today" is the date in this place.
const LIMIT_CURRENCY = "INR";
const TIME_ZONE = "Asia/Kolkata";
const OLD_AFTER_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const warning = z.discriminatedUnion("code", [
  z.object({ code: z.literal("SAME_FILE"), expenseId: z.uuid().nullable() }),
  z.object({ code: z.literal("SAME_DETAILS"), expenseId: z.uuid().nullable() }),
  z.object({ code: z.literal("OVER_LIMIT"), limitMinor: z.int() }),
  z.object({ code: z.literal("LIMIT_NOT_CHECKED") }),
  z.object({ code: z.literal("FUTURE_DATE") }),
  z.object({ code: z.literal("OLD_DATE") }),
  z.object({ code: z.literal("TAX_ABOVE_TOTAL") }),
]);
export type Warning = z.infer<typeof warning>;

// The Swedish format is the same as ISO: 2026-12-25.
export const dateDaysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toLocaleDateString("sv-SE", { timeZone: TIME_ZONE });

const checkDate = (purchasedOn: string): Warning[] => {
  const age = (Date.parse(dateDaysAgo(0)) - Date.parse(purchasedOn)) / DAY_MS;
  if (age < 0) return [{ code: "FUTURE_DATE" }];
  return age > OLD_AFTER_DAYS ? [{ code: "OLD_DATE" }] : [];
};

export const findWarnings = async (
  tx: Prisma.TransactionClient,
  id: string,
  details: CompleteDetails,
  fileHash: string | undefined,
  demoId: string | null,
): Promise<Warning[]> => {
  const { merchant, purchasedOn, currency, totalMinor, taxMinor, category } = details;
  // Drafts are left out, because people often upload twice and delete one.
  const other = { id: { not: id }, status: { in: SENT_TO_MANAGER }, employee: { demoId } };
  const newestFirst = { select: { id: true }, orderBy: { submittedAt: "desc" } } as const;
  const sameFile = fileHash
    ? await tx.expense.findFirst({ where: { ...other, receipt: { fileHash } }, ...newestFirst })
    : null;
  const sameDetails = await tx.expense.findFirst({
    where: {
      ...other,
      merchant: { equals: merchant, mode: "insensitive" },
      purchasedOn: new Date(purchasedOn),
      currency,
      totalMinor,
    },
    ...newestFirst,
  });
  const limitMinor = demoId
    ? DEMO_LIMITS[category]
    : (await tx.categoryLimit.findUnique({ where: { category } }))?.maxTotalMinor;

  const warnings: Warning[] = [];
  if (sameFile) warnings.push({ code: "SAME_FILE", expenseId: sameFile.id });
  else if (sameDetails) warnings.push({ code: "SAME_DETAILS", expenseId: sameDetails.id });
  if (limitMinor && currency !== LIMIT_CURRENCY) warnings.push({ code: "LIMIT_NOT_CHECKED" });
  else if (limitMinor && totalMinor > limitMinor) {
    warnings.push({ code: "OVER_LIMIT", limitMinor });
  }
  warnings.push(...checkDate(purchasedOn));
  if (taxMinor !== null && taxMinor > totalMinor) warnings.push({ code: "TAX_ABOVE_TOTAL" });
  return warnings;
};

/** Keeps the link to the other expense only for people who may open it. */
export const withVisibleLinks = async (saved: Prisma.JsonValue, user: SessionUser): Promise<Warning[]> => {
  const warnings = z.array(warning).parse(saved);
  const ids = warnings.flatMap((item) => ("expenseId" in item && item.expenseId ? [item.expenseId] : []));
  if (ids.length === 0) return warnings;
  const rows = await db.expense.findMany({
    where: { id: { in: ids }, ...visibleTo(user) },
    select: { id: true },
  });
  const visible = new Set(rows.map((row) => row.id));
  return warnings.map((item) =>
    "expenseId" in item && item.expenseId && !visible.has(item.expenseId)
      ? { ...item, expenseId: null }
      : item,
  );
};
