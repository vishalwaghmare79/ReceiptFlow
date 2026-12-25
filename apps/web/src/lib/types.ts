export type Role = "EMPLOYEE" | "MANAGER" | "ADMIN";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId: string | null;
  mustChangePassword: boolean;
}

export interface NamedItem {
  id: string;
  name: string;
}

export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  team: NamedItem | null;
}

export interface Team extends NamedItem {
  manager: NamedItem | null;
  memberCount: number;
}

export interface CategoryLimit {
  category: string;
  maxTotalMinor: number | null;
}

export const ROLE_NAMES: Record<Role, string> = { EMPLOYEE: "Employee", MANAGER: "Manager", ADMIN: "Admin" };
