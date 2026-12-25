import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, ApiError } from "../lib/api";
import type { CurrentUser } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { FormError } from "../ui/States";
import { AuthCard } from "./AuthCard";
import { currentUserKey } from "./useCurrentUser";

export const ChangePassword = ({ user }: { user: CurrentUser }) => {
  usePageTitle("Change password");
  const [mismatch, setMismatch] = useState(false);
  const navigate = useNavigate();
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: (body: object) => api("POST", "/auth/password", body),
    onSuccess: () => {
      client.setQueryData(currentUserKey, { ...user, mustChangePassword: false });
      void navigate("/", { replace: true });
    },
  });
  const fields = change.error instanceof ApiError ? change.error.fields : {};

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { currentPassword, newPassword, repeat } = Object.fromEntries(new FormData(event.currentTarget));
    const differs = repeat !== newPassword;
    setMismatch(differs);
    if (!differs) change.mutate({ currentPassword, newPassword });
  };

  return (
    <AuthCard
      title={user.mustChangePassword ? "Choose your password" : "Change password"}
      intro={user.mustChangePassword ? "Replace the temporary password an admin gave you." : undefined}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {Object.keys(fields).length === 0 && <FormError error={change.error} />}
        {/* Lets password managers save the new password against the right account. */}
        <input type="email" name="username" value={user.email} autoComplete="username" readOnly hidden />
        <Field
          label={user.mustChangePassword ? "Temporary password" : "Current password"}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          error={fields.currentPassword}
          required
        />
        <Field
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters. Three or four random words work well."
          error={fields.newPassword}
          minLength={12}
          required
        />
        <Field
          label="Repeat new password"
          name="repeat"
          type="password"
          autoComplete="new-password"
          error={mismatch ? "The two passwords do not match." : undefined}
          required
        />
        <Button type="submit" busy={change.isPending} className="w-full">
          Save password
        </Button>
        {!user.mustChangePassword && (
          <Link to="/" className="block py-1 text-center font-medium underline-offset-4 hover:underline">
            Cancel
          </Link>
        )}
      </form>
    </AuthCard>
  );
};
