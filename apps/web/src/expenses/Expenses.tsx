import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { SampleReceipts } from "../demo/SampleReceipts";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import { formatMinor } from "../lib/money";
import type { Expense } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Pagination } from "../ui/Pagination";
import { LoadError, Loading, PageHeader } from "../ui/States";
import { StatusBadge } from "./StatusBadge";
import { UploadDialog } from "./UploadDialog";

interface ExpensePageData {
  expenses: Expense[];
  page: number;
  totalPages: number;
}

const REFRESH_MS = 5_000;

export const Expenses = ({ isDemo }: { isDemo: boolean }) => {
  usePageTitle("My expenses");
  const [page, setPage] = useState(1);
  const [uploading, setUploading] = useState(false);
  const list = useQuery({
    queryKey: ["expenses", page],
    queryFn: () => api<ExpensePageData>("GET", `/expenses?page=${page}`),
    placeholderData: keepPreviousData,
    // Keeps checking only while a receipt is still being read.
    refetchInterval: ({ state }) =>
      state.data?.expenses.some(({ status }) => status === "PROCESSING") ? REFRESH_MS : false,
  });

  const addButton = <Button onClick={() => setUploading(true)}>Add receipt</Button>;
  const isEmpty = list.data?.expenses.length === 0;

  return (
    <>
      <PageHeader title="My expenses" action={list.data && !isEmpty && addButton} />
      {list.isPending && <Loading />}
      {list.isError && !list.data && <LoadError error={list.error} onRetry={() => void list.refetch()} />}
      {isEmpty && (
        <div className="rounded-lg border border-line bg-paper px-6 py-14 text-center">
          <p className="text-lg font-medium">No expenses yet</p>
          <p className="mb-5 mt-1 text-muted">Start with a photo or PDF of a receipt.</p>
          {addButton}
        </div>
      )}
      {list.data && !isEmpty && (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
            {list.data.expenses.map((expense) => (
              <li key={expense.id}>
                <Link
                  to={`/expenses/${expense.id}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 hover:bg-tint sm:px-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{expense.merchant ?? "New receipt"}</span>
                    <span className="block text-sm text-muted">
                      Added {formatDateTime(expense.createdAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-4">
                    {expense.totalMinor !== null && (
                      <span className="font-mono">{formatMinor(expense.totalMinor, expense.currency)}</span>
                    )}
                    <StatusBadge status={expense.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination page={list.data.page} totalPages={list.data.totalPages} onChange={setPage} />
        </>
      )}
      {uploading &&
        (isDemo ? (
          <SampleReceipts onClose={() => setUploading(false)} />
        ) : (
          <UploadDialog onClose={() => setUploading(false)} />
        ))}
    </>
  );
};
