import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { formatMinor, parseToMinor } from "../lib/money";
import type { CategoryLimit } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field } from "../ui/Field";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";

const nameOf = (category: string) => {
  const words = category.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const LimitForm = ({ limit, onClose }: { limit: CategoryLimit; onClose: () => void }) => {
  const client = useQueryClient();
  const [invalid, setInvalid] = useState<string>();
  const save = useMutation({
    mutationFn: (maxTotalMinor: number | null) =>
      api("PUT", `/admin/limits/${limit.category}`, { maxTotalMinor }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["limits"] });
      onClose();
    },
  });
  const serverError = save.error instanceof ApiError ? save.error.fields.maxTotalMinor : undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = new FormData(event.currentTarget).get("amount");
    const text = typeof amount === "string" ? amount.trim() : "";
    const minor = text === "" ? null : parseToMinor(text);
    if (text !== "" && !minor) return setInvalid("Enter an amount above zero, such as 1500 or 1500.50.");
    setInvalid(undefined);
    save.mutate(minor);
  };

  return (
    <Dialog title={`${nameOf(limit.category)} limit`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {!serverError && <FormError error={save.error} />}
        <Field
          label="Highest amount for one expense, in rupees"
          name="amount"
          inputMode="decimal"
          className="font-mono"
          defaultValue={limit.maxTotalMinor === null ? "" : limit.maxTotalMinor / 100}
          hint="Leave empty for no limit. Going over it warns the manager but does not block the expense."
          error={invalid ?? serverError}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const Limits = () => {
  usePageTitle("Limits");
  const [editing, setEditing] = useState<CategoryLimit | null>(null);
  const limits = useQuery({
    queryKey: ["limits"],
    queryFn: () => api<{ limits: CategoryLimit[] }>("GET", "/admin/limits"),
  });

  return (
    <>
      <PageHeader title="Limits" />
      {limits.isPending && <Loading />}
      {limits.isError && <LoadError error={limits.error} onRetry={() => void limits.refetch()} />}
      <ul className="divide-y divide-line rounded-lg border-line bg-paper has-[li]:border">
        {limits.data?.limits.map((limit) => (
          <li key={limit.category} className="flex items-center gap-4 px-4 py-2 sm:px-5">
            <p className="flex-1 font-medium">{nameOf(limit.category)}</p>
            <p className={limit.maxTotalMinor === null ? "text-muted" : "font-mono"}>
              {limit.maxTotalMinor === null ? "No limit" : formatMinor(limit.maxTotalMinor)}
            </p>
            <Button variant="quiet" className="px-3" onClick={() => setEditing(limit)}>
              Edit<span className="sr-only"> {nameOf(limit.category)} limit</span>
            </Button>
          </li>
        ))}
      </ul>
      {editing && <LimitForm limit={editing} onClose={() => setEditing(null)} />}
    </>
  );
};
