import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import { formatMinor } from "../lib/money";
import type { WaitingExpense } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Pagination } from "../ui/Pagination";
import { LoadError, Loading, PageHeader } from "../ui/States";

interface ApprovalsData {
  expenses: WaitingExpense[];
  page: number;
  total: number;
  totalPages: number;
}

export const Approvals = () => {
  usePageTitle("Approvals");
  const [wanted, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["approvals", wanted],
    queryFn: () => api<ApprovalsData>("GET", `/approvals?page=${wanted}`),
    placeholderData: keepPreviousData,
  });
  const data = list.data;
  // Deciding on the last expense of the last page leaves that page empty.
  if (data && !list.isPlaceholderData && wanted > data.totalPages) setPage(data.totalPages);

  return (
    <>
      <PageHeader
        title="Approvals"
        action={data && data.total > 0 && <p className="text-muted">{data.total} waiting for you</p>}
      />
      {list.isPending && <Loading />}
      {list.isError && !data && <LoadError error={list.error} onRetry={() => void list.refetch()} />}
      {data?.total === 0 && (
        <div className="rounded-lg border border-line bg-paper px-6 py-14 text-center">
          <p className="text-lg font-medium">Nothing is waiting for you</p>
          <p className="mt-1 text-muted">Expenses appear here when someone submits them to you.</p>
        </div>
      )}
      {data && data.total > 0 && (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
            {data.expenses.map((expense) => (
              <li key={expense.id}>
                <Link
                  to={`/expenses/${expense.id}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 hover:bg-tint sm:px-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{expense.merchant}</span>
                    <span className="block text-sm text-muted">
                      {expense.employee.name}, {formatDateTime(expense.submittedAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-4">
                    {expense.warningCount > 0 && (
                      <span className="flex items-center gap-1.5 text-sm font-medium">
                        <TriangleAlert size={16} aria-hidden="true" />
                        {expense.warningCount} to check
                      </span>
                    )}
                    <span className="font-mono">
                      {formatMinor(expense.totalMinor ?? 0, expense.currency)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </>
      )}
    </>
  );
};
