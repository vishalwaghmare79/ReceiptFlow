import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { currentUserKey } from "./auth/useCurrentUser";
import "./index.css";
import { ApiError } from "./lib/api";

// A session can end, or a role can change, while a page is open. Checking who is logged in shows the right page.
const checkAccess = (error: Error) => {
  if (!(error instanceof ApiError)) return;
  if (["NOT_LOGGED_IN", "NOT_ALLOWED", "PASSWORD_CHANGE_REQUIRED"].includes(error.code)) {
    void client.invalidateQueries({ queryKey: currentUserKey });
  }
};

const client = new QueryClient({
  queryCache: new QueryCache({ onError: checkAccess }),
  mutationCache: new MutationCache({ onError: checkAccess }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Trying again only helps when the connection or the server failed.
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
