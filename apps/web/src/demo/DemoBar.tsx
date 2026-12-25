import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { switchUser } from "../auth/useCurrentUser";
import { api } from "../lib/api";
import { homeOf, type CurrentUser } from "../lib/types";
import { Button } from "../ui/Button";

export const DemoBar = ({ user }: { user: CurrentUser }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const change = useMutation({
    mutationFn: () => api<{ user: CurrentUser }>("POST", "/demo/switch"),
    onSuccess: async (result) => {
      await navigate(homeOf(result.user));
      switchUser(client, result.user);
    },
  });
  const isManager = user.role === "MANAGER";

  return (
    <div className="bg-ink text-paper">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
        <p className="text-sm" role={change.isError ? "alert" : undefined}>
          {change.error?.message ??
            `Demo: you are ${user.name}, ${isManager ? "a manager" : "an employee"}. This copy is only yours, and is deleted after a day.`}
        </p>
        <Button variant="onDark" busy={change.isPending} onClick={() => change.mutate()}>
          {isManager ? "Switch to employee" : "Switch to manager"}
        </Button>
      </div>
    </div>
  );
};
