import { Router } from "express";
import { z } from "zod";
import { currentUser } from "../auth/middleware.js";
import { hashPassword, temporaryPassword } from "../auth/password.js";
import { email } from "../auth/routes.js";
import { db } from "../db.js";
import { conflict, idParam, notFound, PAGE_SIZE, pageQuery } from "../errors.js";
import { Prisma, Role } from "../generated/prisma/client.js";
import { lockPeople } from "./lock.js";

const details = {
  name: z.string().trim().min(1, "Enter a name.").max(100),
  role: z.enum(Role),
  teamId: z.uuid().nullable(),
};
const createBody = z.object({ ...details, email, teamId: details.teamId.default(null) });
const updateBody = z.object({ ...details, active: z.boolean() }).partial();

const select = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  mustChangePassword: true,
  team: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

export const userRoutes = Router();

userRoutes.get("/", async (req, res) => {
  const { page } = pageQuery.parse(req.query);
  const [users, total] = await Promise.all([
    db.user.findMany({
      where: { demoId: null },
      select,
      orderBy: [{ active: "desc" }, { name: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.user.count({ where: { demoId: null } }),
  ]);
  res.json({ users, page, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
});

userRoutes.post("/", async (req, res) => {
  const body = createBody.parse(req.body);
  if (await db.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
    throw conflict("Someone already uses this email.", "email");
  }
  const password = temporaryPassword();
  const user = await db.user.create({
    data: { ...body, passwordHash: await hashPassword(password) },
    select,
  });
  // Shown to the admin once. Only the hash is kept.
  res.status(201).json({ user, temporaryPassword: password });
});

userRoutes.patch("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = updateBody.parse(req.body);

  const user = await db.$transaction(async (tx) => {
    await lockPeople(tx, req);
    const current = await tx.user.findUnique({
      where: { id, demoId: null },
      include: { managedTeams: true },
    });
    if (!current) throw notFound("This person");

    const role = body.role ?? current.role;
    const active = body.active ?? current.active;
    // With the check in lockPeople, this means there is always at least one admin: the one making the change.
    if (id === currentUser(req).id && (role !== current.role || !active)) {
      throw conflict("You cannot change your own role or deactivate yourself.");
    }
    if (current.managedTeams.length > 0 && (role !== Role.MANAGER || !active)) {
      const teams = current.managedTeams.map((team) => team.name).join(", ");
      throw conflict(`${current.name} manages ${teams}. Choose another manager first.`);
    }

    if (!active) await tx.session.deleteMany({ where: { userId: id } });
    return tx.user.update({ where: { id }, data: body, select });
  });
  res.json({ user });
});

userRoutes.post("/:id/reset-password", async (req, res) => {
  const { id } = idParam.parse(req.params);
  if (id === currentUser(req).id) throw conflict("Change your own password from your account page.");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  await db.$transaction([
    db.user.update({ where: { id, demoId: null }, data: { passwordHash, mustChangePassword: true } }),
    db.session.deleteMany({ where: { userId: id } }),
  ]);
  res.json({ temporaryPassword: password });
});
