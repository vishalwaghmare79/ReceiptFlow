import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { parseToMinor, toAmountText } from "../lib/money";
import { CATEGORY_NAMES, type Details, type ExpenseDetails } from "../lib/types";
import { Button } from "../ui/Button";
import { Field, SelectField } from "../ui/Field";
import { FormError } from "../ui/States";

const AMOUNT_ERROR = "Enter an amount such as 1180 or 1180.50.";
const IMPORTANT = ["merchant", "purchasedOn", "currency", "totalMinor", "category"] as const;

const textOf = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

const explain = (expense: ExpenseDetails) => {
  if (IMPORTANT.every((name) => expense[name] === null)) {
    return "The receipt could not be read automatically. Please type the details from it.";
  }
  const missing = IMPORTANT.filter((name) => expense[name] === null).length;
  if (missing > 0) return "Some details could not be read. Fill in the empty fields and check the rest.";
  return "Check every detail against the receipt, because automatic reading can make mistakes.";
};

export const DetailsForm = ({ expense }: { expense: ExpenseDetails }) => {
  const client = useQueryClient();
  const [amountErrors, setAmountErrors] = useState<{ totalMinor?: string; taxMinor?: string }>({});
  const save = useMutation({
    mutationFn: async ({ details, submit }: { details: Details; submit: boolean }) => {
      await api("PATCH", `/expenses/${expense.id}`, details);
      if (submit) await api("POST", `/expenses/${expense.id}/submit`);
    },
    // Also after an error, because the details may be saved even if submitting failed.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["expense", expense.id] }),
        client.invalidateQueries({ queryKey: ["expenses"] }),
      ]),
  });
  const fields: Record<string, string> = {
    ...(save.error instanceof ApiError ? save.error.fields : {}),
    ...amountErrors,
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const form = new FormData(event.currentTarget);
    const total = textOf(form, "total");
    const tax = textOf(form, "tax");
    const totalMinor = parseToMinor(total);
    const taxMinor = parseToMinor(tax);
    const errors = {
      ...(total && totalMinor === null && { totalMinor: AMOUNT_ERROR }),
      ...(tax && taxMinor === null && { taxMinor: AMOUNT_ERROR }),
    };
    setAmountErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate({
      submit: button?.value !== "later",
      details: {
        merchant: textOf(form, "merchant") || null,
        purchasedOn: textOf(form, "purchasedOn") || null,
        currency: textOf(form, "currency").toUpperCase() || null,
        totalMinor,
        taxMinor,
        category: textOf(form, "category") || null,
      },
    });
  };

  return (
    <section aria-labelledby="details" className="rounded-lg border border-line bg-paper p-4">
      <h2 id="details" className="font-semibold">
        Details
      </h2>
      <p className="mb-4 mt-1 text-sm text-muted">{explain(expense)}</p>
      <form onSubmit={handleSubmit} onChange={() => save.isSuccess && save.reset()} className="space-y-4">
        {Object.keys(fields).length === 0 && <FormError error={save.error} />}
        <Field
          label="Shop or company"
          name="merchant"
          defaultValue={expense.merchant ?? ""}
          error={fields.merchant}
          maxLength={200}
        />
        <Field
          label="Date on the receipt"
          name="purchasedOn"
          type="date"
          defaultValue={expense.purchasedOn ?? ""}
          error={fields.purchasedOn}
        />
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field
            label="Total"
            name="total"
            inputMode="decimal"
            className="font-mono"
            defaultValue={toAmountText(expense.totalMinor)}
            error={fields.totalMinor}
          />
          <Field
            label="Currency"
            name="currency"
            className="font-mono uppercase"
            defaultValue={expense.currency ?? ""}
            error={fields.currency}
            maxLength={3}
          />
        </div>
        <Field
          label="Tax included"
          name="tax"
          inputMode="decimal"
          className="font-mono"
          hint="Leave empty if the receipt shows no tax."
          defaultValue={toAmountText(expense.taxMinor)}
          error={fields.taxMinor}
        />
        <SelectField
          label="Category"
          name="category"
          defaultValue={expense.category ?? ""}
          error={fields.category}
        >
          <option value="">Choose a category</option>
          {Object.entries(CATEGORY_NAMES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </SelectField>
        <Button type="submit" busy={save.isPending} className="w-full">
          Submit for approval
        </Button>
        <Button type="submit" value="later" variant="secondary" disabled={save.isPending} className="w-full">
          Save for later
        </Button>
        <p role="status" className="text-center text-sm text-approve empty:hidden">
          {save.isSuccess && "Saved"}
        </p>
      </form>
    </section>
  );
};
