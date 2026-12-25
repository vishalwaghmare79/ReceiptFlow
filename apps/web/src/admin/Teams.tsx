import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { NamedItem, Team } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, SelectField } from "../ui/Field";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";
import { useTeams } from "./useTeams";

const TeamForm = ({
  team,
  managers,
  onClose,
}: {
  team: Team | null;
  managers: NamedItem[];
  onClose: () => void;
}) => {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (body: object) =>
      team ? api("PATCH", `/admin/teams/${team.id}`, body) : api("POST", "/admin/teams", body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["teams"] });
      void client.invalidateQueries({ queryKey: ["people"] });
      onClose();
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { name, managerId } = Object.fromEntries(new FormData(event.currentTarget));
    save.mutate({ name, managerId: managerId || null });
  };

  return (
    <Dialog title={team ? `Edit ${team.name}` : "Add team"} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {Object.keys(fields).length === 0 && <FormError error={save.error} />}
        <Field
          label="Team name"
          name="name"
          defaultValue={team?.name}
          error={fields.name}
          maxLength={100}
          required
        />
        <SelectField
          label="Manager"
          name="managerId"
          hint="Approves this team's expenses. Only people with the manager role are listed."
          defaultValue={team?.manager?.id ?? ""}
          error={fields.managerId}
        >
          <option value="">No manager yet</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </SelectField>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {team ? "Save" : "Add team"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const Teams = () => {
  usePageTitle("Teams");
  const teams = useTeams();
  const [editing, setEditing] = useState<Team | "new" | null>(null);

  return (
    <>
      <PageHeader title="Teams" action={<Button onClick={() => setEditing("new")}>Add team</Button>} />
      {teams.isPending && <Loading />}
      {teams.isError && <LoadError error={teams.error} onRetry={() => void teams.refetch()} />}
      {teams.data?.teams.length === 0 && (
        <p className="rounded-lg border border-line bg-paper px-6 py-12 text-center">
          No teams yet. Add one so expenses have a manager to approve them.
        </p>
      )}
      <ul className="divide-y divide-line rounded-lg border-line bg-paper has-[li]:border">
        {teams.data?.teams.map((team) => (
          <li key={team.id} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <p className="font-medium">{team.name}</p>
              <p className={`text-sm ${team.manager ? "text-muted" : "text-reject"}`}>
                {team.manager ? `Managed by ${team.manager.name}` : "No manager"}, {team.memberCount}{" "}
                {team.memberCount === 1 ? "member" : "members"}
              </p>
            </div>
            <Button variant="quiet" className="px-3" onClick={() => setEditing(team)}>
              Edit<span className="sr-only"> {team.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      {editing && teams.data && (
        <TeamForm
          team={editing === "new" ? null : editing}
          managers={teams.data.managers}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
};
