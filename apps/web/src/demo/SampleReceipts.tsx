import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "../lib/api";
import { Dialog } from "../ui/Dialog";
import { FormError, LoadError, Loading } from "../ui/States";
import { Button } from "../ui/Button";

interface Sample {
  shop: string;
  merchant: string;
  about: string;
}

/** Takes the place of the upload form, because demo visitors should not upload private receipts. */
export const SampleReceipts = ({ onClose }: { onClose: () => void }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const samples = useQuery({
    queryKey: ["demo-receipts"],
    queryFn: async () => (await api<{ receipts: Sample[] }>("GET", "/demo/receipts")).receipts,
  });
  const add = useMutation({
    mutationFn: (shop: string) => api<{ expense: { id: string } }>("POST", `/demo/receipts/${shop}`),
    onSuccess: ({ expense }) => {
      void client.invalidateQueries({ queryKey: ["expenses"] });
      void navigate(`/expenses/${expense.id}`);
    },
  });

  return (
    <Dialog title="Choose a sample receipt" onClose={onClose}>
      <p className="mb-4 text-sm text-muted">
        In the demo, each receipt has a prepared result, so no AI service is called.
      </p>
      {samples.isPending && <Loading />}
      {samples.isError && <LoadError error={samples.error} onRetry={() => void samples.refetch()} />}
      <ul className="space-y-2">
        {samples.data?.map(({ shop, merchant, about }) => (
          <li key={shop}>
            <button
              type="button"
              disabled={add.isPending}
              onClick={() => add.mutate(shop)}
              className="flex w-full items-center gap-4 rounded-md border border-field p-3 text-left hover:border-ink hover:bg-tint disabled:opacity-55"
            >
              <img
                src={`/api/demo/receipts/${shop}`}
                alt=""
                className="h-20 w-16 border border-line object-cover object-top"
              />
              <span>
                <span className="block font-medium">{merchant}</span>
                <span className="block text-sm text-muted">{about}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-5 space-y-4">
        <FormError error={add.error} />
        <Button variant="secondary" className="w-full" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
};
