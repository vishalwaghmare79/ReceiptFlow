import { formatDate, formatDateTime } from "../lib/dates";
import { formatMinor } from "../lib/money";
import { CATEGORY_NAMES, type Details, type HistoryEntry } from "../lib/types";

const ACTIONS: Record<string, string> = {
  UPLOADED: "Receipt uploaded",
  READING_TIMED_OUT: "The receipt was not read in time",
  READ: "Details read from the receipt",
  READING_FAILED: "The receipt could not be read",
  READING_RETRIED: "Reading tried again",
  EDITED: "Details changed",
  SUBMITTED: "Submitted for approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

const DETAIL_NAMES: Record<keyof Details, string> = {
  merchant: "Shop",
  purchasedOn: "Date",
  currency: "Currency",
  totalMinor: "Total",
  taxMinor: "Tax",
  category: "Category",
};

const describe = (name: keyof Details, values: Partial<Details> | undefined, currency: string | null) => {
  const value = values?.[name] ?? null;
  if (value === null) return "empty";
  if (typeof value === "number") return formatMinor(value, currency);
  if (name === "purchasedOn") return formatDate(value);
  if (name === "category") return CATEGORY_NAMES[value] ?? value;
  return value;
};

// Always in the same order as the form, whatever order they were saved in.
const changedNames = (after: Partial<Details>) =>
  (Object.keys(DETAIL_NAMES) as (keyof Details)[]).filter((name) => name in after);

interface Props {
  entries: HistoryEntry[];
  currency: string | null;
}

export const History = ({ entries, currency }: Props) => (
  <section aria-labelledby="history" className="rounded-lg border border-line bg-paper p-4">
    <h2 id="history" className="mb-3 font-semibold">
      History
    </h2>
    <ol className="space-y-3">
      {entries.map((entry) => (
        <li key={entry.id}>
          <p>{ACTIONS[entry.action] ?? entry.action}</p>
          {entry.after && (
            <ul className="text-sm">
              {changedNames(entry.after).map((name) => (
                <li key={name} className="break-words">
                  {DETAIL_NAMES[name]}: {describe(name, entry.before, currency)} to{" "}
                  {describe(name, entry.after, currency)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted">
            {entry.actor?.name ?? "ReceiptFlow"}, {formatDateTime(entry.createdAt)}
          </p>
        </li>
      ))}
    </ol>
  </section>
);
