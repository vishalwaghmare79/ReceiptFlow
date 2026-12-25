import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Pagination } from "../ui/Pagination";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";

interface FailedJob {
  id: string;
  error: string;
  failedAt: string;
}

interface FailedJobsPage {
  jobs: FailedJob[];
  page: number;
  totalPages: number;
}

export const FailedJobs = () => {
  usePageTitle("Failed jobs");
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["failed-jobs", page],
    queryFn: () => api<FailedJobsPage>("GET", `/admin/failed-jobs?page=${page}`),
    placeholderData: keepPreviousData,
  });
  const act = useMutation({
    mutationFn: ({ id, retry }: { id: string; retry: boolean }) =>
      retry ? api("POST", `/admin/failed-jobs/${id}/retry`) : api("DELETE", `/admin/failed-jobs/${id}`),
    // Also after an error, because another admin may have handled the job already.
    onSettled: () => client.invalidateQueries({ queryKey: ["failed-jobs"] }),
  });

  return (
    <>
      <PageHeader title="Failed jobs" />
      <p className="-mt-3 mb-6 max-w-2xl text-muted">
        Receipts that could not be read automatically. Employees can already type the details themselves, so
        trying again is only useful after fixing the cause.
      </p>
      {act.isError && (
        <div className="mb-4">
          <FormError error={act.error} />
        </div>
      )}
      {list.isPending && <Loading />}
      {list.isError && !list.data && <LoadError error={list.error} onRetry={() => void list.refetch()} />}
      {list.data?.jobs.length === 0 && (
        <p className="rounded-lg border border-line bg-paper px-6 py-12 text-center">Nothing has failed.</p>
      )}
      {list.data && list.data.jobs.length > 0 && (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
            {list.data.jobs.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5"
              >
                <div>
                  <p className="font-medium">{job.error}</p>
                  <p className="text-sm text-muted">{formatDateTime(job.failedAt)}</p>
                </div>
                <div className="-ml-3 flex sm:ml-0">
                  <Button
                    variant="quiet"
                    className="px-3"
                    disabled={act.isPending}
                    onClick={() => act.mutate({ id: job.id, retry: true })}
                  >
                    Try again
                  </Button>
                  <Button
                    variant="quiet"
                    className="px-3 text-reject"
                    disabled={act.isPending}
                    onClick={() => act.mutate({ id: job.id, retry: false })}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={list.data.page} totalPages={list.data.totalPages} onChange={setPage} />
        </>
      )}
    </>
  );
};
