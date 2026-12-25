import { Router } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { conflict, HttpError, idParam } from "../errors.js";
import { Role, type Prisma } from "../generated/prisma/client.js";
import { lockPeople } from "./lock.js";

const createBody = z.object({
  name: z.string().trim().min(1, "Enter a team name.").max(100),
  managerId: z.uuid().nullable().default(null),
});
const updateBody = z.object({ name: createBody.shape.name, managerId: z.uuid().nullable() }).partial();

const select = {
  id: true,
  name: true,
  manager: { select: { id: true, name: true } },
  _count: { select: { members: { where: { active: true } } } },
} satisfies Prisma.TeamSelect;

type TeamRow = Prisma.TeamGetPayload<{ select: typeof select }>;
const toTeam = ({ _count, ...team }: TeamRow) => ({ ...team, memberCount: _count.members });

const checkName = async (tx: Prisma.TransactionClient, name: string | undefined, id?: string) => {
  if (name === undefined) return;
  const existing = await tx.team.findFirst({ where: { name, demoId: null }, select: { id: true } });
  if (existing && existing.id !== id) throw conflict("A team already has this name.", "name");
};

const checkManager = async (tx: Prisma.TransactionClient, managerId: string | null | undefined) => {
  if (!managerId) return;
  const manager = await tx.user.findUnique({ where: { id: managerId, demoId: null } });
  if (!manager?.active || manager.role !== Role.MANAGER) {
    const message = "Choose an active person with the manager role.";
    throw new HttpError(400, "INVALID_INPUT", message, { managerId: message });
  }
};

export const teamRoutes = Router();

teamRoutes.get("/", async (_req, res) => {
  const [teams, managers] = await Promise.all([
    db.team.findMany({ where: { demoId: null }, select, orderBy: { name: "asc" } }),
    db.user.findMany({
      where: { role: Role.MANAGER, active: true, demoId: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  res.json({ teams: teams.map(toTeam), managers });
});

teamRoutes.post("/", async (req, res) => {
  const body = createBody.parse(req.body);
  const team = await db.$transaction(async (tx) => {
    await lockPeople(tx, req);
    await checkName(tx, body.name);
    await checkManager(tx, body.managerId);
    return tx.team.create({ data: body, select });
  });
  res.status(201).json({ team: toTeam(team) });
});

teamRoutes.patch("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = updateBody.parse(req.body);
  const team = await db.$transaction(async (tx) => {
    await lockPeople(tx, req);
    await checkName(tx, body.name, id);
    await checkManager(tx, body.managerId);
    return tx.team.update({ where: { id, demoId: null }, data: body, select });
  });
  res.json({ team: toTeam(team) });
});
