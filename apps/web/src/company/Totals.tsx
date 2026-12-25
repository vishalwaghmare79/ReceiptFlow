import { formatMonth } from "../lib/dates";
import { formatMinor } from "../lib/money";
import { CATEGORY_NAMES } from "../lib/types";

export type GroupBy = "category" | "team" | "month";

export interface Total {
  /** The category, team or month. Null means no team. */
  key: string | null;
  name: string | null;
  currency: string;
  count: number;
  waitingMinor: number;
  approvedMinor: number;
  rejectedMinor: number;
}

const AMOUNTS = ["waitingMinor", "approvedMinor", "rejectedMinor"] as const;

const nameOf = ({ key, name }: Total, groupBy: GroupBy) => {
  if (key === null) return "No team";
  if (groupBy === "month") return formatMonth(key);
  return groupBy === "team" ? (name ?? "Unknown team") : (CATEGORY_NAMES[key] ?? key);
};

// The newest month first, and everything else by name.
const sorted = (totals: Total[], groupBy: GroupBy) =>
  totals.toSorted((a, b) =>
    groupBy === "month"
      ? (b.key ?? "").localeCompare(a.key ?? "")
      : nameOf(a, groupBy).localeCompare(nameOf(b, groupBy)),
  );

const addUp = (rows: Total[], currency: string) => ({
  currency,
  count: rows.reduce((sum, row) => sum + row.count, 0),
  waitingMinor: rows.reduce((sum, row) => sum + row.waitingMinor, 0),
  approvedMinor: rows.reduce((sum, row) => sum + row.approvedMinor, 0),
  rejectedMinor: rows.reduce((sum, row) => sum + row.rejectedMinor, 0),
});

const cell = "whitespace-nowrap px-4 py-3 text-right font-mono";

const Amounts = ({ row }: { row: Omit<Total, "key" | "name"> }) => (
  <>
    <td className={cell}>{row.count}</td>
    {AMOUNTS.map((name) => (
      <td key={name} className={cell}>
        {row[name] === 0 ? <span className="text-muted">-</span> : formatMinor(row[name], row.currency)}
      </td>
    ))}
  </>
);

export const Totals = ({ totals, groupBy }: { totals: Total[]; groupBy: GroupBy }) => {
  const currencies = [...new Set(totals.map((row) => row.currency))].sort();
  return (
    <div
      className="overflow-x-auto rounded-lg border border-line bg-paper"
      tabIndex={0}
      role="group"
      aria-label="Totals"
    >
      <table className="w-full text-left">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              {{ category: "Category", team: "Team", month: "Month on receipt" }[groupBy]}
            </th>
            {["Expenses", "Waiting", "Approved", "Rejected"].map((name) => (
              <th key={name} scope="col" className="px-4 py-3 text-right font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {sorted(totals, groupBy).map((row) => (
            <tr key={`${row.key} ${row.currency}`}>
              <th scope="row" className="px-4 py-3 font-normal">
                {nameOf(row, groupBy)}
                {currencies.length > 1 && <span className="text-muted"> in {row.currency}</span>}
              </th>
              <Amounts row={row} />
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-field font-semibold">
          {currencies.map((currency) => (
            <tr key={currency}>
              <th scope="row" className="px-4 py-3">
                {currencies.length > 1 ? `Total in ${currency}` : "Total"}
              </th>
              <Amounts
                row={addUp(
                  totals.filter((row) => row.currency === currency),
                  currency,
                )}
              />
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
};
