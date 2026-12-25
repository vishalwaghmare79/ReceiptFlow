import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { ROLE_NAMES, type Person } from "../lib/types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, SelectField } from "../ui/Field";
import { FormError, LoadError, Loading } from "../ui/States";
import type { IssuedPassword } from "./TemporaryPassword";
import { useTeams } from "./useTeams";

interface Props {
  person: Person | null;
  isSelf: boolean;
  onClose: () => void;
  onCreated: (issued: IssuedPassword) => void;
}

export const PersonForm = ({ person, isSelf, onClose, onCreated }: Props) => {
  const client = useQueryClient();
  const teams = useTeams();
  const save = useMutation({
    mutationFn: (body: object) =>
      person
        ? api<{ user: Person; temporaryPassword?: string }>("PATCH", `/admin/users/${person.id}`, body)
        : api<{ user: Person; temporaryPassword?: string }>("POST", "/admin/users", body),
    onSuccess: ({ user, temporaryPassword }) => {
      void client.invalidateQueries({ queryKey: ["people"] });
      void client.invalidateQueries({ queryKey: ["teams"] });
      if (isSelf) void client.invalidateQueries({ queryKey: ["me"] });
      onClose();
      if (temporaryPassword) onCreated({ name: user.name, password: temporaryPassword });
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { active, teamId, ...values } = Object.fromEntries(new FormData(event.currentTarget));
    save.mutate({ ...values, teamId: teamId || null, ...(active && { active: active === "yes" }) });
  };

  return (
    <Dialog title={person ? `Edit ${person.name}` : "Add person"} onClose={onClose}>
      {teams.isPending && <Loading />}
      {teams.isError && <LoadError error={teams.error} onRetry={() => void teams.refetch()} />}
      {teams.data && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {Object.keys(fields).length === 0 && <FormError error={save.error} />}
          <Field
            label="Name"
            name="name"
            defaultValue={person?.name}
            error={fields.name}
            maxLength={100}
            required
          />
          {!person && <Field label="Email" name="email" type="email" error={fields.email} required />}
          {!isSelf && (
            <SelectField
              label="Role"
              name="role"
              defaultValue={person?.role ?? "EMPLOYEE"}
              error={fields.role}
            >
              {Object.entries(ROLE_NAMES).map(([role, name]) => (
                <option key={role} value={role}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            label="Team"
            name="teamId"
            hint="Their expenses go to this team's manager."
            defaultValue={person?.team?.id ?? ""}
            error={fields.teamId}
          >
            <option value="">No team</option>
            {teams.data.teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </SelectField>
          {person && !isSelf && (
            <SelectField
              label="Account"
              name="active"
              hint="A deactivated person is logged out and cannot log in."
              defaultValue={person.active ? "yes" : "no"}
            >
              <option value="yes">Active</option>
              <option value="no">Deactivated</option>
            </SelectField>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" busy={save.isPending}>
              {person ? "Save" : "Add person"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
};
