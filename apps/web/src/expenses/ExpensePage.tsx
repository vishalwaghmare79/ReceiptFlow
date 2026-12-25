import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api } from "../lib/api";
import type { ExpenseDetails, ExpenseStatus } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";
import { Decision } from "./Decision";
import { DetailsForm } from "./DetailsForm";
import { ExpenseSummary } from "./ExpenseSummary";
import { History } from "./History";
import { StatusBadge } from "./StatusBadge";

const REFRESH_MS = 2_000;
const DELETABLE: ExpenseStatus[] = ["PROCESSING", "NEEDS_REVIEW"];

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
  const location = useLocation();
  const [deleting, setDeleting] = useState(false);
  const details = useQuery({
    queryKey: ["expense", id],
    queryFn: async () => (await api<{ expense: ExpenseDetails }>("GET", `/expenses/${id}`)).expense,
    refetchInterval: ({ state }) => (state.data?.status === "PROCESSING" ? REFRESH_MS : false),
  });
  const expense = details.data;
  // The list this was opened from, when there is one.
  const openedFrom = (location.state as { back?: { to: string; text: string } } | null)?.back;
  const usual =
    expense && !expense.isOwn ? { to: "/approvals", text: "Approvals" } : { to: "/", text: "My expenses" };
  const back = openedFrom ?? usual;

  return (
    <>
      <Link
        to={back.to}
        className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-muted underline-offset-4 hover:text-text hover:underline"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        {back.text}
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
              {expense.submittedAt && (
                <>
                  {/* A decision comes after what it is based on. A result comes first. */}
                  {!expense.canDecide && <Decision expense={expense} />}
                  <ExpenseSummary expense={expense} />
                  {expense.canDecide && <Decision expense={expense} />}
                </>
              )}
              <History entries={expense.history} currency={expense.currency} />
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
