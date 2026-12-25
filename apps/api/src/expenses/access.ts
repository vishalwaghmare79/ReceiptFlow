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

/** Your own, and once submitted, those of your team. Admins see everyone's once submitted. */
export const visibleTo = ({ id, role }: SessionUser): Prisma.ExpenseWhereInput => {
  const visible: Prisma.ExpenseWhereInput[] = [{ employeeId: id, status: { not: ExpenseStatus.DELETED } }];
  if (role === Role.ADMIN) visible.push({ status: { in: SENT_TO_MANAGER } });
  if (role === Role.MANAGER) visible.push({ status: { in: SENT_TO_MANAGER }, ...fromTeamOf(id) });
  return { OR: visible };
};
