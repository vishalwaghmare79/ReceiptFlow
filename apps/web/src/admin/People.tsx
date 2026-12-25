import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { ROLE_NAMES, type CurrentUser, type Person } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Pagination } from "../ui/Pagination";
import { FormError, LoadError, Loading, PageHeader } from "../ui/States";
import { PersonForm } from "./PersonForm";
import { TemporaryPassword, type IssuedPassword } from "./TemporaryPassword";

interface PeoplePage {
  users: Person[];
  page: number;
  totalPages: number;
}

const Tag = ({ children }: { children: string }) => (
  <span className="rounded bg-tint px-2 py-0.5 text-sm text-muted">{children}</span>
);

export const People = ({ currentUser }: { currentUser: CurrentUser }) => {
  usePageTitle("People");
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Person | "new" | null>(null);
  const [resetting, setResetting] = useState<Person | null>(null);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);

  const people = useQuery({
    queryKey: ["people", page],
    queryFn: () => api<PeoplePage>("GET", `/admin/users?page=${page}`),
    placeholderData: keepPreviousData,
  });
  const reset = useMutation({
    mutationFn: (person: Person) =>
      api<{ temporaryPassword: string }>("POST", `/admin/users/${person.id}/reset-password`),
    onSuccess: ({ temporaryPassword }, person) => {
      setResetting(null);
      setIssued({ name: person.name, password: temporaryPassword });
      void client.invalidateQueries({ queryKey: ["people"] });
    },
  });

  const closeReset = () => {
    setResetting(null);
    reset.reset();
  };

  return (
    <>
      <PageHeader title="People" action={<Button onClick={() => setEditing("new")}>Add person</Button>} />
      {people.isPending && <Loading />}
      {people.isError && <LoadError error={people.error} onRetry={() => void people.refetch()} />}
      {people.data && (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
            {people.data.users.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {person.name}
                    {!person.active && <Tag>Deactivated</Tag>}
                    {person.active && person.mustChangePassword && <Tag>Temporary password</Tag>}
                  </p>
                  <p className="truncate text-sm text-muted">{person.email}</p>
                </div>
                <p className="w-full text-sm sm:w-44">
                  {ROLE_NAMES[person.role]}
                  {person.team && <span className="text-muted">, {person.team.name}</span>}
                </p>
                <div className="-ml-3 flex sm:ml-0 sm:w-56">
                  <Button variant="quiet" className="px-3" onClick={() => setEditing(person)}>
                    Edit<span className="sr-only"> {person.name}</span>
                  </Button>
                  {person.id !== currentUser.id && (
                    <Button variant="quiet" className="px-3" onClick={() => setResetting(person)}>
                      Reset password<span className="sr-only"> for {person.name}</span>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={people.data.page} totalPages={people.data.totalPages} onChange={setPage} />
        </>
      )}

      {editing && (
        <PersonForm
          person={editing === "new" ? null : editing}
          isSelf={editing !== "new" && editing.id === currentUser.id}
          onClose={() => setEditing(null)}
          onCreated={setIssued}
        />
      )}
      {resetting && (
        <Dialog title={`Reset password for ${resetting.name}?`} onClose={closeReset}>
          <p>They will be logged out everywhere and will need the new temporary password to log in.</p>
          <div className="mt-6 space-y-4">
            <FormError error={reset.error} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={closeReset}>
                Cancel
              </Button>
              <Button busy={reset.isPending} onClick={() => reset.mutate(resetting)}>
                Reset password
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {issued && <TemporaryPassword issued={issued} onClose={() => setIssued(null)} />}
    </>
  );
};
