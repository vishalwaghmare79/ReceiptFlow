import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { formatDate } from "../lib/dates";
import { formatMinor } from "../lib/money";
import { CATEGORY_NAMES, type ExpenseDetails, type Warning } from "../lib/types";

const explain = (warning: Warning) => {
  switch (warning.code) {
    case "SAME_FILE":
      return "This same receipt file was submitted before.";
    case "SAME_DETAILS":
      return "An expense with the same shop, date and total was submitted before.";
    case "OVER_LIMIT":
      return `The total is above the limit of ${formatMinor(warning.limitMinor, "INR")} for this category.`;
    case "LIMIT_NOT_CHECKED":
      return "The spending limit was not checked, because the total is not in rupees.";
    case "FUTURE_DATE":
      return "The date on the receipt was in the future.";
    case "OLD_DATE":
      return "The receipt was more than 90 days old.";
    case "TAX_ABOVE_TOTAL":
      return "The tax is higher than the total.";
  }
};

const Warnings = ({ warnings }: { warnings: Warning[] }) => (
  <section aria-labelledby="warnings" className="rounded-lg border border-ink bg-paper p-4">
    <h2 id="warnings" className="mb-3 flex items-center gap-2 font-semibold">
      <TriangleAlert size={18} aria-hidden="true" />
      Please check
    </h2>
    <ul className="space-y-3">
      {warnings.map((warning) => (
        <li key={warning.code}>
          {explain(warning)}{" "}
          {"expenseId" in warning && warning.expenseId && (
            <Link to={`/expenses/${warning.expenseId}`} className="font-medium underline underline-offset-4">
              Open the other one
            </Link>
          )}
        </li>
      ))}
    </ul>
  </section>
);

export const ExpenseSummary = ({ expense }: { expense: ExpenseDetails }) => {
  const { merchant, purchasedOn, totalMinor, taxMinor, currency, category } = expense;
  const rows = [
    ["Submitted by", expense.employee.name],
    ["Shop or company", merchant],
    ["Date on the receipt", purchasedOn && formatDate(purchasedOn)],
    ["Total", totalMinor !== null && formatMinor(totalMinor, currency)],
    ["Tax included", taxMinor === null ? "Not shown" : formatMinor(taxMinor, currency)],
    ["Category", category && CATEGORY_NAMES[category]],
  ] as const;

  return (
    <>
      {expense.warnings.length > 0 && <Warnings warnings={expense.warnings} />}
      <section aria-labelledby="details" className="rounded-lg border border-line bg-paper p-4">
        <h2 id="details" className="mb-3 font-semibold">
          Details
        </h2>
        <dl className="space-y-3">
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-muted">{name}</dt>
              <dd className={`break-words ${name === "Total" ? "font-mono text-xl font-medium" : ""}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
};
