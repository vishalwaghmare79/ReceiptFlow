import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import type { CurrentUser } from "../lib/types";

export const currentUserKey = ["me"];

// Used after logging in. Anything loaded for a previous person, whose session had ended, is removed.
export const switchUser = (client: QueryClient, user: CurrentUser) => {
  client.setQueryData(currentUserKey, user);
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== currentUserKey[0] });
};

// Null means logged out. Other failures, such as no connection, stay errors.
export const useCurrentUser = () =>
  useQuery({
    queryKey: currentUserKey,
    queryFn: async () => {
      try {
        return (await api<{ user: CurrentUser }>("GET", "/auth/me")).user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
