import type { Request } from "express";
import { currentUser } from "../auth/middleware.js";
import { HttpError } from "../errors.js";
import { Role, type Prisma } from "../generated/prisma/client.js";

// Changes to people and team managers run one at a time, so two of them cannot break a rule together.
// For example: making someone a team's manager while someone else removes their manager role.
export const lockPeople = async (tx: Prisma.TransactionClient, req: Request) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1)`;
  // Another admin may have removed this one while the request waited. Without this check, two admins
  // removing each other at the same moment would leave nobody in charge.
  const admin = await tx.user.findUnique({ where: { id: currentUser(req).id } });
  if (!admin?.active || admin.role !== Role.ADMIN) {
    throw new HttpError(403, "NOT_ALLOWED", "You do not have access to this.");
  }
};
