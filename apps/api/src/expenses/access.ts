// Who may see which expenses. Every request uses these, so the rules are in one place.
import type { SessionUser } from "../auth/session.js";
import { ExpenseStatus, Role, type Prisma } from "../generated/prisma/client.js";

export const SENT_TO_MANAGER: ExpenseStatus[] = [
  ExpenseStatus.SUBMITTED,
  ExpenseStatus.APPROVED,
  ExpenseStatus.REJECTED,
];

// Someone else's expense looks the same as one that does not exist.
export const ownExpense = (id: string, employeeId: string): Prisma.ExpenseWhereInput => ({
  id,
  employeeId,
  status: { not: ExpenseStatus.DELETED },
});

/** Expenses of a team's employees. A manager's own expenses are decided by an admin. */
export const fromTeamOf = (managerId: string): Prisma.ExpenseWhereInput => ({
  team: { managerId },
  employee: { role: Role.EMPLOYEE },
});

/** Submitted expenses: everyone's for an admin, and those of their own teams for a manager. */
export const submittedTo = ({ id, role }: SessionUser): Prisma.ExpenseWhereInput => ({
  status: { in: SENT_TO_MANAGER },
  // Demo visitors have their own copy of everything, which is not part of the company.
  ...(role === Role.ADMIN ? { employee: { demoId: null } } : fromTeamOf(id)),
});

/** Your own, and what was submitted to you. Someone who manages no team sees only their own. */
export const visibleTo = (user: SessionUser): Prisma.ExpenseWhereInput => ({
  OR: [{ employeeId: user.id, status: { not: ExpenseStatus.DELETED } }, submittedTo(user)],
});
