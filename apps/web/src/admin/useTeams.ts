import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { NamedItem, Team } from "../lib/types";

export const useTeams = () =>
  useQuery({
    queryKey: ["teams"],
    queryFn: () => api<{ teams: Team[]; managers: NamedItem[] }>("GET", "/admin/teams"),
  });
