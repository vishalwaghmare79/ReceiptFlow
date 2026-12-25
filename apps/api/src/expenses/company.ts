// What a manager's teams, or the whole company, submitted. Drafts are private and never appear here.
import { Router } from "express";
import { z } from "zod";
import { currentUser, requireRole } from "../auth/middleware.js";
import type { SessionUser } from "../auth/session.js";
import { db } from "../db.js";
import { PAGE_SIZE, pageQuery } from "../errors.js";
import { Category, ExpenseStatus, Role, type Prisma } from "../generated/prisma/client.js";
import { submittedTo } from "./access.js";
import { expenseColumns, toExpense } from "./service.js";

const filters = z.object({
  status: z.enum(["SUBMITTED", "APPROVED", "REJECTED"]).optional(),
  category: z.enum(Category).optional(),
  teamId: z.uuid().optional(),
  /** The month on the receipt, for example 2026-12. */
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Enter a month such as 2026-12.")
    .optional(),
});
const listQuery = filters.extend(pageQuery.shape);
const totalsQuery = filters.extend({ groupBy: z.enum(["category", "team", "month"]).default("category") });

const inMonth = (month: string) => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return { gte: new Date(Date.UTC(year, number - 1, 1)), lt: new Date(Date.UTC(year, number, 1)) };
};

const matching = (
  user: SessionUser,
  { status, category, teamId, month }: z.infer<typeof filters>,
): Prisma.ExpenseWhereInput => ({
  // Kept apart, so a filter can only make the list shorter.
  AND: [submittedTo(user), { status, category, teamId, purchasedOn: month && inMonth(month) }],
});

export const companyRoutes = Router();
companyRoutes.use(requireRole(Role.MANAGER, Role.ADMIN));

companyRoutes.get("/", async (req, res) => {
  const { page, ...chosen } = listQuery.parse(req.query);
  const where = matching(currentUser(req), chosen);
  const [expenses, total] = await Promise.all([
    db.expense.findMany({
      where,
      select: {
        ...expenseColumns,
        submittedAt: true,
        employee: { select: { name: true } },
        team: { select: { name: true } },
      },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.expense.count({ where }),
  ]);
  res.json({
    expenses: expenses.map(toExpense),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  });
});

const COLUMNS = { category: "category", team: "teamId", month: "purchasedOn" } as const;
const AMOUNTS = {
  [ExpenseStatus.SUBMITTED]: "waitingMinor",
  [ExpenseStatus.APPROVED]: "approvedMinor",
  [ExpenseStatus.REJECTED]: "rejectedMinor",
} as const;

companyRoutes.get("/totals", async (req, res) => {
  const { groupBy, ...chosen } = totalsQuery.parse(req.query);
  const column = COLUMNS[groupBy];
  const rows = await db.expense.groupBy({
    by: ["currency", "status", column],
    where: matching(currentUser(req), chosen),
    _sum: { totalMinor: true },
    _count: true,
  });
  const teams = groupBy === "team" ? await db.team.findMany({ select: { id: true, name: true } }) : [];
  const teamNames = new Map(teams.map(({ id, name }) => [id, name]));

  // Different currencies are never added together.
  const totals = new Map<string, ReturnType<typeof empty>>();
  const empty = (key: string | null, currency: string) => ({
    key,
    name: key && groupBy === "team" ? (teamNames.get(key) ?? null) : null,
    currency,
    count: 0,
    waitingMinor: 0,
    approvedMinor: 0,
    rejectedMinor: 0,
  });
  for (const row of rows) {
    const value = row[column] ?? null;
    const key = value instanceof Date ? value.toISOString().slice(0, 7) : value;
    const currency = row.currency ?? "";
    const id = `${key} ${currency}`;
    const group = totals.get(id) ?? empty(key, currency);
    group.count += row._count;
    group[AMOUNTS[row.status as keyof typeof AMOUNTS]] += Number(row._sum.totalMinor ?? 0);
    totals.set(id, group);
  }
  res.json({ totals: [...totals.values()] });
});
