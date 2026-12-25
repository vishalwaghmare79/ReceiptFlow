export type Role = "EMPLOYEE" | "MANAGER" | "ADMIN";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId: string | null;
  mustChangePassword: boolean;
  /** A visitor trying the app with sample data. */
  isDemo: boolean;
}

/** A demo manager starts where the work is. Everyone else starts with their own expenses. */
export const homeOf = ({ isDemo, role }: CurrentUser) => (isDemo && role === "MANAGER" ? "/approvals" : "/");

export interface NamedItem {
  id: string;
  name: string;
}

export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  team: NamedItem | null;
}

export interface Team extends NamedItem {
  manager: NamedItem | null;
  memberCount: number;
}

export interface CategoryLimit {
  category: string;
  maxTotalMinor: number | null;
}

export type ExpenseStatus = "PROCESSING" | "NEEDS_REVIEW" | "SUBMITTED" | "APPROVED" | "REJECTED";

/** What the receipt says. Null means it is not known yet. */
export interface Details {
  merchant: string | null;
  purchasedOn: string | null;
  currency: string | null;
  totalMinor: number | null;
  taxMinor: number | null;
  category: string | null;
}

export interface Expense extends Details {
  id: string;
  status: ExpenseStatus;
  createdAt: string;
  receipt: { mimeType: string; pageCount: number };
}

export interface HistoryEntry {
  id: string;
  action: string;
  createdAt: string;
  actor: { name: string } | null;
  /** Only for corrections: the values that changed. */
  before?: Partial<Details>;
  after?: Partial<Details>;
}

export type Warning =
  | { code: "SAME_FILE" | "SAME_DETAILS"; expenseId: string | null }
  | { code: "OVER_LIMIT"; limitMinor: number }
  | { code: "LIMIT_NOT_CHECKED" | "FUTURE_DATE" | "OLD_DATE" | "TAX_ABOVE_TOTAL" };

export interface ExpenseDetails extends Expense {
  history: HistoryEntry[];
  lastReading: "OK" | "FAILED" | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedBy: { name: string } | null;
  rejectReason: string | null;
  warnings: Warning[];
  employee: { name: string };
  isOwn: boolean;
  canDecide: boolean;
  /** Who decides. Null means an admin. */
  manager: string | null;
}

export interface WaitingExpense extends Expense {
  employee: { name: string };
  submittedAt: string;
  warningCount: number;
}

export const CATEGORY_NAMES: Record<string, string> = {
  TRAVEL: "Travel",
  MEALS: "Meals",
  LODGING: "Lodging",
  OFFICE_SUPPLIES: "Office supplies",
  SOFTWARE: "Software",
  OTHER: "Other",
};

export const ROLE_NAMES: Record<Role, string> = { EMPLOYEE: "Employee", MANAGER: "Manager", ADMIN: "Admin" };
