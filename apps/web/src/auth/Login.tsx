import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Navigate, useLocation } from "react-router";
import { TryDemo } from "../demo/TryDemo";
import { api } from "../lib/api";
import { homeOf, type CurrentUser } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { FormError } from "../ui/States";
import { AuthCard } from "./AuthCard";
import { switchUser, useCurrentUser } from "./useCurrentUser";

export const Login = () => {
  usePageTitle("Log in");
  const { data: user } = useCurrentUser();
  const { state } = useLocation();
  const client = useQueryClient();
  const login = useMutation({
    mutationFn: (body: object) => api<{ user: CurrentUser }>("POST", "/auth/login", body),
    onSuccess: (result) => switchUser(client, result.user),
  });

  if (user) return <Navigate to={(!user.isDemo && state?.from) || homeOf(user)} replace />;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <AuthCard title="Log in">
      <form onSubmit={handleSubmit} className="space-y-5">
        <FormError error={login.error} />
        <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <Button type="submit" busy={login.isPending} className="w-full">
          {login.isPending ? "Logging in..." : "Log in"}
        </Button>
        <p className="text-sm text-muted">Forgot your password? Ask an admin to reset it.</p>
      </form>
      <TryDemo />
    </AuthCard>
  );
};
