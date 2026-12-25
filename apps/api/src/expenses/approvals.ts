import { Router } from "express";
import { currentUser, requireRole } from "../auth/middleware.js";
import type { SessionUser } from "../auth/session.js";
import { db } from "../db.js";
import { conflict, HttpError, notFound, PAGE_SIZE, pageQuery } from "../errors.js";
import { ExpenseStatus, Role, type Prisma } from "../generated/prisma/client.js";
import { fromTeamOf, ownExpense, visibleTo } from "./access.js";
import { toDetails, type Details } from "./details.js";
import { expenseColumns, toExpense } from "./service.js";
import { findWarnings } from "./warnings.js";

const REQUIRED = ["merchant", "purchasedOn", "currency", "totalMinor", "category"] as const;
export type CompleteDetails = Details & { [Name in (typeof REQUIRED)[number]]: NonNullable<Details[Name]> };

export const deciderColumns = {
  employeeId: true,
  employee: { select: { name: true, role: true } },
  team: { select: { manager: { select: { id: true, name: true } } } },
} as const;
type DeciderRow = Prisma.ExpenseGetPayload<{ select: typeof deciderColumns }>;

/** The manager who decides, or null when an admin does. */
export const managerOf = ({ employee, team }: DeciderRow) =>
  employee.role === Role.EMPLOYEE ? (team?.manager ?? null) : null;

export const canDecide = (user: SessionUser, expense: DeciderRow & { status: ExpenseStatus }) => {
  if (expense.status !== ExpenseStatus.SUBMITTED || expense.employeeId === user.id) return false;
  const manager = managerOf(expense);
  return manager ? manager.id === user.id : user.role === Role.ADMIN;
};

/** The same rule as canDecide, for finding them in the database. */
const waitingFor = ({ id, role }: SessionUser): Prisma.ExpenseWhereInput => ({
  status: ExpenseStatus.SUBMITTED,
  employeeId: { not: id },
  ...(role === Role.MANAGER
    ? fromTeamOf(id)
    : {
        employee: { demoId: null },
        OR: [{ employee: { role: { not: Role.EMPLOYEE } } }, { teamId: null }, { team: { managerId: null } }],
      }),
});

// Until the transaction ends, nobody else can change this expense. What is read after this stays true.
const lockExpense = (tx: Prisma.TransactionClient, id: string) =>
  tx.$executeRaw`SELECT 1 FROM expenses WHERE id = ${id}::uuid FOR UPDATE`;

const checkComplete = (details: Details) => {
  const missing = REQUIRED.filter((name) => details[name] === null);
  if (missing.length > 0) {
    const fields = Object.fromEntries(missing.map((name) => [name, "Fill this in."]));
    throw new HttpError(400, "INCOMPLETE", "Fill in the missing details before submitting.", fields);
  }
  return details as CompleteDetails;
};

export const submit = (id: string, user: SessionUser) =>
  db.$transaction(async (tx) => {
    // One submission at a time, so two copies of a receipt sent together still find each other.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(3)`;
    await lockExpense(tx, id);
    const expense = await tx.expense.findFirst({
      where: ownExpense(id, user.id),
      include: { receipt: true, employee: { select: { teamId: true, demoId: true } } },
    });
    if (!expense) throw notFound("This expense");
    if (expense.status === ExpenseStatus.PROCESSING) throw conflict("The receipt is still being read.");
    if (expense.status !== ExpenseStatus.NEEDS_REVIEW) throw conflict("This expense was already submitted.");

    const details = checkComplete(toDetails(expense));
    const warnings = await findWarnings(tx, id, details, expense.receipt?.fileHash, expense.employee.demoId);
    await tx.expense.update({
      where: { id },
      data: {
        status: ExpenseStatus.SUBMITTED,
        submittedAt: new Date(),
        teamId: expense.employee.teamId,
        warnings,
      },
    });
    await tx.auditEntry.create({
      data: { expenseId: id, actorId: user.id, action: "SUBMITTED", after: { ...details, warnings } },
    });
  });

type Decision = { status: "APPROVED" } | { status: "REJECTED"; rejectReason: string };

const decide = (id: string, user: SessionUser, decision: Decision) =>
  db.$transaction(async (tx) => {
    await lockExpense(tx, id);
    const expense = await tx.expense.findFirst({
      where: { id, ...visibleTo(user) },
      select: { status: true, decidedBy: { select: { name: true } }, ...deciderColumns },
    });
    if (!expense) throw notFound("This expense");
    if (expense.decidedBy) {
      const result = expense.status === ExpenseStatus.APPROVED ? "approved" : "rejected";
      throw conflict(`${expense.decidedBy.name} already ${result} this expense.`);
    }
    if (!canDecide(user, expense)) {
      const own = expense.employeeId === user.id;
      const message = own ? "You cannot decide on your own expense." : "This expense is not yours to decide.";
      throw new HttpError(403, "NOT_ALLOWED", message);
    }

    await tx.expense.update({
      where: { id },
      data: { ...decision, decidedById: user.id, decidedAt: new Date() },
    });
    await tx.auditEntry.create({
      data: {
        expenseId: id,
        actorId: user.id,
        action: decision.status,
        ...(decision.status === "REJECTED" && { after: { reason: decision.rejectReason } }),
      },
    });
  });

export const approve = (id: string, user: SessionUser) => decide(id, user, { status: "APPROVED" });
export const reject = (id: string, user: SessionUser, rejectReason: string) =>
  decide(id, user, { status: "REJECTED", rejectReason });

export const approvalRoutes = Router();

approvalRoutes.get("/", requireRole(Role.MANAGER, Role.ADMIN), async (req, res) => {
  const { page } = pageQuery.parse(req.query);
  const where = waitingFor(currentUser(req));
  const [expenses, total] = await Promise.all([
    db.expense.findMany({
      where,
      select: { ...expenseColumns, submittedAt: true, warnings: true, employee: { select: { name: true } } },
      // The one that has waited longest comes first.
      orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.expense.count({ where }),
  ]);
  res.json({
    expenses: expenses.map(({ warnings, ...expense }) => ({
      ...toExpense(expense),
      warningCount: Array.isArray(warnings) ? warnings.length : 0,
    })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  });
});
