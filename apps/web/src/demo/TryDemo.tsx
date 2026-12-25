import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { switchUser } from "../auth/useCurrentUser";
import { api } from "../lib/api";
import type { CurrentUser, Role } from "../lib/types";
import { Button } from "../ui/Button";
import { FormError } from "../ui/States";

export const TryDemo = () => {
  const client = useQueryClient();
  const demo = useQuery({
    queryKey: ["demo"],
    queryFn: () => api<{ enabled: boolean }>("GET", "/demo"),
    staleTime: Infinity,
  });
  const start = useMutation({
    mutationFn: (role: Role) => api<{ user: CurrentUser }>("POST", "/demo", { role }),
    onSuccess: ({ user }) => switchUser(client, user),
  });
  if (!demo.data?.enabled) return null;

  return (
    <section aria-labelledby="demo" className="mt-6 border-t border-dashed border-field/60 pt-6">
      <h2 id="demo" className="font-semibold">
        Just looking around?
      </h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        Try it with sample data. No account needed, and you can switch sides at any time.
      </p>
      <FormError error={start.error} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["EMPLOYEE", "MANAGER"] as const).map((role) => (
          <Button
            key={role}
            variant="secondary"
            busy={start.isPending && start.variables === role}
            disabled={start.isPending}
            onClick={() => start.mutate(role)}
          >
            {role === "EMPLOYEE" ? "As employee" : "As manager"}
          </Button>
        ))}
      </div>
    </section>
  );
};
