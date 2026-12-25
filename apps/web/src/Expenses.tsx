import { usePageTitle } from "./lib/usePageTitle";
import { PageHeader } from "./ui/States";

export const Expenses = () => {
  usePageTitle("My expenses");
  return (
    <>
      <PageHeader title="My expenses" />
      <div className="rounded-lg border border-line bg-paper px-6 py-14 text-center">
        <p className="text-lg font-medium">No expenses yet</p>
        <p className="mt-1 text-muted">Your receipts and their approval status will be listed here.</p>
      </div>
    </>
  );
};
