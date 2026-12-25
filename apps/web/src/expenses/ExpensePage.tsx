import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import type { ExpenseDetails, ExpenseStatus } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";
import { DetailsForm } from "./DetailsForm";
import { StatusBadge } from "./StatusBadge";

const REFRESH_MS = 2_000;
const DELETABLE: ExpenseStatus[] = ["PROCESSING", "NEEDS_REVIEW"];

const ACTIONS: Record<string, string> = {
  UPLOADED: "Receipt uploaded",
  READING_TIMED_OUT: "The receipt was not read in time",
  READ: "Details read from the receipt",
  READING_FAILED: "The receipt could not be read",
  READING_RETRIED: "Reading tried again",
  EDITED: "Details changed",
};

const DeleteDialog = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => api("DELETE", `/expenses/${id}`),
    onSuccess: async () => {
      await navigate("/", { replace: true });
      client.removeQueries({ queryKey: ["expense", id] });
      void client.invalidateQueries({ queryKey: ["expenses"] });
    },
  });

  return (
    <Dialog title="Delete this expense?" onClose={onClose}>
      <p>The receipt will be removed. This cannot be undone.</p>
      <div className="mt-6 space-y-4">
        <FormError error={remove.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Delete
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

const ReceiptFile = ({ expense }: { expense: ExpenseDetails }) => {
  const url = `/api/expenses/${expense.id}/receipt`;
  const isPicture = expense.receipt.mimeType.startsWith("image/");
  return (
    <section aria-label="Receipt" className="rounded-lg border border-line bg-paper p-4">
      {isPicture ? (
        <img src={url} alt="Uploaded receipt" className="mx-auto max-h-[70vh] object-contain" />
      ) : (
        <p className="py-10 text-center">
          PDF receipt, {expense.receipt.pageCount} {expense.receipt.pageCount === 1 ? "page" : "pages"}
        </p>
      )}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="mt-4 flex min-h-11 items-center justify-center gap-2 font-medium underline-offset-4 hover:underline"
      >
        Open full size
        <ExternalLink size={16} aria-hidden="true" />
      </a>
    </section>
  );
};

export const ExpensePage = () => {
  usePageTitle("Expense");
  const { id = "" } = useParams();
  const [deleting, setDeleting] = useState(false);
  const details = useQuery({
    queryKey: ["expense", id],
    queryFn: async () => (await api<{ expense: ExpenseDetails }>("GET", `/expenses/${id}`)).expense,
    refetchInterval: ({ state }) => (state.data?.status === "PROCESSING" ? REFRESH_MS : false),
  });
  const expense = details.data;

  return (
    <>
      <Link
        to="/"
        className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-muted underline-offset-4 hover:text-text hover:underline"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        My expenses
      </Link>
      {details.isPending && <Loading />}
      {details.isError && !expense && (
        <>
          <PageHeader title="Expense" />
          <LoadError error={details.error} onRetry={() => void details.refetch()} />
        </>
      )}
      {expense && (
        <>
          <PageHeader
            title={expense.merchant ?? "New receipt"}
            action={<StatusBadge status={expense.status} />}
          />
          <div className="grid gap-6 md:grid-cols-[1fr_22rem]">
            <ReceiptFile expense={expense} />
            <div className="space-y-6">
              {expense.status === "PROCESSING" && (
                <p role="status" className="rounded-lg border border-line bg-paper p-4">
                  Your receipt is being read. You can leave this page and come back later.
                </p>
              )}
              {expense.status === "NEEDS_REVIEW" && <DetailsForm expense={expense} />}
              <section aria-labelledby="history" className="rounded-lg border border-line bg-paper p-4">
                <h2 id="history" className="mb-3 font-semibold">
                  History
                </h2>
                <ol className="space-y-3">
                  {expense.history.map((entry) => (
                    <li key={entry.id}>
                      <p>{ACTIONS[entry.action] ?? entry.action}</p>
                      <p className="text-sm text-muted">
                        {entry.actor?.name ?? "ReceiptFlow"}, {formatDateTime(entry.createdAt)}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
              {DELETABLE.includes(expense.status) && (
                <Button variant="secondary" className="w-full text-reject" onClick={() => setDeleting(true)}>
                  Delete expense
                </Button>
              )}
            </div>
          </div>
        </>
      )}
      {deleting && <DeleteDialog id={id} onClose={() => setDeleting(false)} />}
    </>
  );
};
