import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import type { ExpenseDetails } from "../lib/types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { TextAreaField } from "../ui/Field";
import { FormError } from "../ui/States";

const useDecision = (id: string, action: "approve" | "reject") => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body?: { reason: string }) => api("POST", `/expenses/${id}/${action}`, body),
    // Also after an error: if someone else decided first, the page then shows what they chose.
    onSettled: (_data, error) => {
      if (error instanceof ApiError && error.status === 400) return undefined;
      return Promise.all([
        client.invalidateQueries({ queryKey: ["expense", id] }),
        client.invalidateQueries({ queryKey: ["approvals"] }),
        client.invalidateQueries({ queryKey: ["company"] }),
      ]);
    },
  });
};

const RejectDialog = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const reject = useDecision(id, "reject");
  const fieldError = reject.error instanceof ApiError ? reject.error.fields.reason : undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    reject.mutate({ reason: typeof reason === "string" ? reason : "" });
  };

  return (
    <Dialog title="Reject this expense?" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <TextAreaField
          label="Reason"
          name="reason"
          rows={4}
          required
          maxLength={500}
          hint="The employee will see this. A rejection cannot be undone."
          error={fieldError}
        />
        {!fieldError && <FormError error={reject.error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" busy={reject.isPending}>
            Reject
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

const Choose = ({ id }: { id: string }) => {
  const [rejecting, setRejecting] = useState(false);
  const approve = useDecision(id, "approve");
  return (
    <section aria-labelledby="decision" className="rounded-lg border border-line bg-paper p-4">
      <h2 id="decision" className="mb-3 font-semibold">
        Your decision
      </h2>
      <FormError error={approve.error} />
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          className="text-reject"
          disabled={approve.isPending}
          onClick={() => setRejecting(true)}
        >
          Reject
        </Button>
        <Button busy={approve.isPending} onClick={() => approve.mutate(undefined)}>
          Approve
        </Button>
      </div>
      {rejecting && <RejectDialog id={id} onClose={() => setRejecting(false)} />}
    </section>
  );
};

export const Decision = ({ expense }: { expense: ExpenseDetails }) => {
  const { id, status, canDecide, manager, isOwn, decidedBy, decidedAt, rejectReason } = expense;
  if (canDecide) return <Choose id={id} />;

  if (decidedBy && decidedAt) {
    const approved = status === "APPROVED";
    return (
      <section
        aria-label="Decision"
        className={`rounded-lg border p-4 ${approved ? "border-approve bg-approve-soft" : "border-reject bg-reject-soft"}`}
      >
        <p className={`font-semibold ${approved ? "text-approve" : "text-reject"}`}>
          {approved ? "Approved" : "Rejected"} by {decidedBy.name}
        </p>
        <p className="text-sm">{formatDateTime(decidedAt)}</p>
        {rejectReason && <p className="mt-3 whitespace-pre-wrap break-words">{rejectReason}</p>}
      </section>
    );
  }

  return (
    <p role="status" className="rounded-lg border border-line bg-paper p-4">
      Waiting for {manager ?? (isOwn ? "another admin" : "an admin")} to decide.
    </p>
  );
};
