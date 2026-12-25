import type { ExpenseStatus } from "../lib/types";

const STATUSES: Record<ExpenseStatus, { text: string; style: string }> = {
  PROCESSING: { text: "Reading receipt", style: "border-field text-muted" },
  NEEDS_REVIEW: { text: "Needs your review", style: "border-ink bg-ink text-paper" },
  SUBMITTED: { text: "Waiting for approval", style: "border-ink text-ink" },
  APPROVED: { text: "Approved", style: "border-approve bg-approve-soft text-approve" },
  REJECTED: { text: "Rejected", style: "border-reject bg-reject-soft text-reject" },
};

export const StatusBadge = ({ status }: { status: ExpenseStatus }) => (
  <span
    className={`whitespace-nowrap rounded border px-2 py-0.5 text-sm font-medium ${STATUSES[status].style}`}
  >
    {STATUSES[status].text}
  </span>
);
