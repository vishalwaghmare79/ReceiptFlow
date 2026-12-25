import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useTeams } from "../admin/useTeams";
import { StatusBadge } from "../expenses/StatusBadge";
import { api } from "../lib/api";
import { formatDate, formatMonth } from "../lib/dates";
import { formatMinor } from "../lib/money";
import { CATEGORY_NAMES, type Expense, type NamedItem } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { SelectField } from "../ui/Field";
import { Pagination } from "../ui/Pagination";
import { LoadError, Loading, PageHeader } from "../ui/States";
import { Totals, type GroupBy, type Total } from "./Totals";

interface CompanyExpense extends Expense {
  employee: { name: string };
  team: { name: string } | null;
}
interface CompanyData {
  expenses: CompanyExpense[];
  page: number;
  total: number;
  totalPages: number;
}

const FILTERS = ["status", "category", "teamId", "month"] as const;
const GROUPS: GroupBy[] = ["category", "team", "month"];

const MONTHS_SHOWN = 24;

// A list, because some browsers have no way to pick a month.
const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: MONTHS_SHOWN }, (_, ago) =>
    new Date(Date.UTC(now.getFullYear(), now.getMonth() - ago, 1)).toISOString().slice(0, 7),
  );
};

const TeamFilter = ({ value, onChange }: { value: string; onChange: (teamId: string) => void }) => {
  const teams: NamedItem[] = useTeams().data?.teams ?? [];
  return (
    <SelectField label="Team" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">All teams</option>
      {teams.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
};

export const CompanyExpenses = ({ isAdmin }: { isAdmin: boolean }) => {
  const title = isAdmin ? "Company expenses" : "Team expenses";
  usePageTitle(title);
  // Kept in the address, so going back from an expense returns to the same list.
  const [params, setParams] = useSearchParams();
  const value = (name: string) => params.get(name) ?? "";
  const groupBy = GROUPS.find((name) => name === params.get("groupBy")) ?? "category";
  const page = Number(params.get("page")) || 1;

  const change = (name: string, next: string) =>
    setParams(
      (current) => {
        const changed = new URLSearchParams(current);
        if (next) changed.set(name, next);
        else changed.delete(name);
        if (name !== "page" && name !== "groupBy") changed.delete("page");
        return changed;
      },
      { replace: true },
    );

  const chosen = FILTERS.filter((name) => params.get(name)).map((name) => [name, value(name)]);
  const query = new URLSearchParams(chosen).toString();
  const list = useQuery({
    queryKey: ["company", "list", query, page],
    queryFn: () => api<CompanyData>("GET", `/company-expenses?${query}&page=${page}`),
    placeholderData: keepPreviousData,
  });
  const totals = useQuery({
    queryKey: ["company", "totals", query, groupBy],
    queryFn: async () => {
      const data = await api<{ totals: Total[] }>(
        "GET",
        `/company-expenses/totals?${query}&groupBy=${groupBy}`,
      );
      return { ...data, groupBy };
    },
    placeholderData: keepPreviousData,
  });
  const error = list.error ?? totals.error;
  const back = { to: `/company?${params.toString()}`, text: title };

  return (
    <>
      <PageHeader title={title} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
        <SelectField
          label="Status"
          value={value("status")}
          onChange={(event) => change("status", event.target.value)}
        >
          <option value="">All statuses</option>
          <option value="SUBMITTED">Waiting for approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </SelectField>
        <SelectField
          label="Category"
          value={value("category")}
          onChange={(event) => change("category", event.target.value)}
        >
          <option value="">All categories</option>
          {Object.entries(CATEGORY_NAMES).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </SelectField>
        {isAdmin && <TeamFilter value={value("teamId")} onChange={(teamId) => change("teamId", teamId)} />}
        <SelectField
          label="Month on receipt"
          value={value("month")}
          onChange={(event) => change("month", event.target.value)}
        >
          <option value="">All months</option>
          {recentMonths().map((month) => (
            <option key={month} value={month}>
              {formatMonth(month)}
            </option>
          ))}
        </SelectField>
      </div>

      {error ? (
        <LoadError
          error={error}
          onRetry={() => {
            void list.refetch();
            void totals.refetch();
          }}
        />
      ) : !list.data || !totals.data ? (
        <Loading />
      ) : list.data.total === 0 ? (
        <div className="rounded-lg border border-line bg-paper px-6 py-14 text-center">
          <p className="text-lg font-medium">
            {chosen.length > 0 ? "Nothing matches" : "Nothing submitted yet"}
          </p>
          <p className="mt-1 text-muted">
            {chosen.length > 0 ? "Try fewer filters." : "Expenses appear here once employees submit them."}
          </p>
          {chosen.length > 0 && (
            <Button variant="secondary" className="mt-4" onClick={() => setParams({}, { replace: true })}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Totals</h2>
            <div role="group" aria-label="Group totals by" className="flex gap-1">
              {GROUPS.map((name) => (
                <Button
                  key={name}
                  variant={name === groupBy ? "primary" : "quiet"}
                  aria-pressed={name === groupBy}
                  onClick={() => change("groupBy", name)}
                >
                  {{ category: "Category", team: "Team", month: "Month" }[name]}
                </Button>
              ))}
            </div>
          </div>
          <Totals totals={totals.data.totals} groupBy={totals.data.groupBy} />

          <h2 className="mb-3 mt-8 text-lg font-semibold">
            {list.data.total} {list.data.total === 1 ? "expense" : "expenses"}
          </h2>
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
            {list.data.expenses.map((expense) => (
              <li key={expense.id}>
                <Link
                  to={`/expenses/${expense.id}`}
                  state={{ back }}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 hover:bg-tint sm:px-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{expense.merchant}</span>
                    <span className="block text-sm text-muted">
                      {expense.employee.name}, {expense.team?.name ?? "no team"}
                      {expense.purchasedOn && `, ${formatDate(expense.purchasedOn)}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-4">
                    <span className="font-mono">
                      {formatMinor(expense.totalMinor ?? 0, expense.currency)}
                    </span>
                    <StatusBadge status={expense.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={list.data.page}
            totalPages={list.data.totalPages}
            onChange={(next) => change("page", String(next))}
          />
        </>
      )}
    </>
  );
};
