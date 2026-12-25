import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { switchUser } from "../auth/useCurrentUser";
import { api } from "../lib/api";
import { ROLE_NAMES, type CurrentUser } from "../lib/types";
import { Button } from "../ui/Button";
import { FormError } from "../ui/States";

const ADMIN_LINKS = [
  { to: "/admin/people", text: "People" },
  { to: "/admin/teams", text: "Teams" },
  { to: "/admin/limits", text: "Limits" },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 font-medium ${
    isActive ? "border-ink text-ink" : "border-transparent text-muted hover:text-text"
  }`;

export const AppLayout = ({ user }: { user: CurrentUser }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: () => api("POST", "/auth/logout"),
    onSuccess: () => {
      // The next person starts on the first page, not on the page this one had open.
      void navigate("/");
      switchUser(client, null);
    },
  });

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-10 focus:bg-paper focus:p-3"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-paper">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex min-h-16 items-center justify-between gap-4">
            <Link to="/" className="flex items-center gap-2.5 text-lg font-semibold">
              <img src="/icon.svg" alt="" className="size-8" />
              ReceiptFlow
            </Link>
            <div className="flex min-w-0 items-center gap-1">
              <Link
                to="/password"
                className="min-w-0 rounded-md px-3 py-1.5 text-right leading-tight hover:bg-tint"
              >
                <span className="block truncate text-sm font-medium">{user.name}</span>
                <span className="block text-sm text-muted">
                  {ROLE_NAMES[user.role]}
                  <span className="sr-only">, change password</span>
                </span>
              </Link>
              <Button
                variant="quiet"
                className="shrink-0 px-3"
                busy={logout.isPending}
                onClick={() => logout.mutate()}
              >
                Log out
              </Button>
            </div>
          </div>
          <nav aria-label="Main" className="-mx-3 flex overflow-x-auto">
            <NavLink to="/" end className={linkClass}>
              My expenses
            </NavLink>
            {user.role === "ADMIN" &&
              ADMIN_LINKS.map(({ to, text }) => (
                <NavLink key={to} to={to} className={linkClass}>
                  {text}
                </NavLink>
              ))}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 py-8 outline-none sm:px-6">
        {logout.isError && (
          <div className="mb-6">
            <FormError error={logout.error} />
          </div>
        )}
        <Outlet />
      </main>
    </>
  );
};
