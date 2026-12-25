import type { ReactNode } from "react";
import { Button } from "./Button";

export const Loading = () => (
  <div role="status" className="flex min-h-48 items-center justify-center gap-3 text-muted">
    <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-line border-t-ink" />
    Loading...
  </div>
);

export const LoadError = ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
  <div role="alert" className="rounded-lg border border-line bg-paper px-6 py-10 text-center">
    <p>{error.message}</p>
    <Button variant="secondary" className="mt-4" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

export const FormError = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="rounded-md bg-reject-soft px-3 py-2.5 text-sm text-reject">
      {error.message}
    </p>
  );

export const PageHeader = ({ title, action }: { title: string; action?: ReactNode }) => (
  <div className="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    {action}
  </div>
);
