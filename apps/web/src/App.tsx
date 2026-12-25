import { Navigate, Route, Routes, useLocation } from "react-router";
import { FailedJobs } from "./admin/FailedJobs";
import { Limits } from "./admin/Limits";
import { People } from "./admin/People";
import { Teams } from "./admin/Teams";
import { ChangePassword } from "./auth/ChangePassword";
import { Login } from "./auth/Login";
import { useCurrentUser } from "./auth/useCurrentUser";
import { CompanyExpenses } from "./company/CompanyExpenses";
import { Approvals } from "./expenses/Approvals";
import { ExpensePage } from "./expenses/ExpensePage";
import { Expenses } from "./expenses/Expenses";
import { AppLayout } from "./layout/AppLayout";
import type { CurrentUser } from "./lib/types";
import { usePageTitle } from "./lib/usePageTitle";
import { LoadError, Loading, PageHeader } from "./ui/States";

const NotFound = () => {
  usePageTitle("Page not found");
  return (
    <>
      <PageHeader title="Page not found" />
      <p>The link may be old, or you may not have access to this page.</p>
    </>
  );
};

const SignedIn = ({ user }: { user: CurrentUser }) => {
  if (user.mustChangePassword) return <ChangePassword user={user} />;
  return (
    <Routes>
      <Route path="/password" element={<ChangePassword user={user} />} />
      <Route element={<AppLayout user={user} />}>
        <Route index element={<Expenses isDemo={user.isDemo} />} />
        <Route path="/expenses/:id" element={<ExpensePage />} />
        {user.role !== "EMPLOYEE" && (
          <>
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/company" element={<CompanyExpenses isAdmin={user.role === "ADMIN"} />} />
          </>
        )}
        {user.role === "ADMIN" && (
          <>
            <Route path="/admin/people" element={<People currentUser={user} />} />
            <Route path="/admin/teams" element={<Teams />} />
            <Route path="/admin/limits" element={<Limits />} />
            <Route path="/admin/failed-jobs" element={<FailedJobs />} />
          </>
        )}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
};

const Protected = () => {
  const me = useCurrentUser();
  const { pathname } = useLocation();
  if (me.isPending) return <Loading />;
  if (me.isError) {
    return (
      <main className="mx-auto max-w-md px-4 py-20">
        <LoadError error={me.error} onRetry={() => void me.refetch()} />
      </main>
    );
  }
  return me.data ? <SignedIn user={me.data} /> : <Navigate to="/login" replace state={{ from: pathname }} />;
};

export const App = () => (
  <Routes>
    <Route path="/login" element={<Login />} />
    <Route path="*" element={<Protected />} />
  </Routes>
);
