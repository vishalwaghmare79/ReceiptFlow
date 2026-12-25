import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import { addUser, app, emptyDatabase, loginAs, PASSWORD } from "./helpers.js";

let admin: Awaited<ReturnType<typeof loginAs>>;
let adminId: string;

beforeEach(async () => {
  await emptyDatabase();
  adminId = (await addUser("ADMIN")).id;
  admin = await loginAs("admin@test.dev");
});
afterAll(() => db.$disconnect());

const SOME_ID = "0198c1f2-0000-7000-8000-000000000000";
const ADMIN_ROUTES = [
  ["get", "/users"],
  ["post", "/users"],
  ["patch", `/users/${SOME_ID}`],
  ["post", `/users/${SOME_ID}/reset-password`],
  ["get", "/teams"],
  ["post", "/teams"],
  ["patch", `/teams/${SOME_ID}`],
  ["get", "/limits"],
  ["put", "/limits/MEALS"],
  ["get", "/failed-jobs"],
  ["post", `/failed-jobs/${SOME_ID}/retry`],
  ["delete", `/failed-jobs/${SOME_ID}`],
] as const;

test("every admin route refuses visitors, employees and managers", async () => {
  await addUser("EMPLOYEE");
  await addUser("MANAGER");
  const employee = await loginAs("employee@test.dev");
  const manager = await loginAs("manager@test.dev");
  for (const [method, path] of ADMIN_ROUTES) {
    const url = `/api/admin${path}`;
    expect((await app()[method](url)).status, `visitor ${method} ${path}`).toBe(401);
    expect((await employee[method](url)).status, `employee ${method} ${path}`).toBe(403);
    expect((await manager[method](url)).status, `manager ${method} ${path}`).toBe(403);
  }
});

test("a new person must replace their temporary password before doing anything else", async () => {
  const created = await admin
    .post("/api/admin/users")
    .send({ name: "New Admin", email: "New@Test.dev", role: "ADMIN" })
    .expect(201);
  expect(created.body.user).toMatchObject({ email: "new@test.dev", mustChangePassword: true, team: null });

  const { temporaryPassword } = created.body;
  const person = await loginAs("new@test.dev", temporaryPassword);
  const blocked = await person.get("/api/admin/users").expect(403);
  expect(blocked.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");
  await person
    .post("/api/auth/password")
    .send({ currentPassword: temporaryPassword, newPassword: "their own password" })
    .expect(204);
  await person.get("/api/admin/users").expect(200);
});

test("people cannot be created with a used email or invalid details", async () => {
  const add = (body: object) => admin.post("/api/admin/users").send(body);
  const used = await add({ name: "Copy", email: "ADMIN@test.dev", role: "EMPLOYEE" }).expect(409);
  expect(used.body.error.fields).toHaveProperty("email");
  const invalid = await add({ name: " ", email: "nope", role: "BOSS" }).expect(400);
  expect(Object.keys(invalid.body.error.fields).sort()).toEqual(["email", "name", "role"]);
  await add({ name: "No team", email: "x@test.dev", role: "EMPLOYEE", teamId: SOME_ID }).expect(409);
});

test("role changes and deactivation take effect immediately", async () => {
  const { id } = await addUser("EMPLOYEE");
  const person = await loginAs("employee@test.dev");
  const change = (body: object) => admin.patch(`/api/admin/users/${id}`).send(body).expect(200);

  await change({ role: "ADMIN" });
  await person.get("/api/admin/users").expect(200);
  await change({ role: "EMPLOYEE" });
  await person.get("/api/admin/users").expect(403);
  await change({ active: false });
  await person.get("/api/auth/me").expect(401);
  expect(await db.session.count({ where: { userId: id } })).toBe(0);
});

test("a password reset logs the person out and stops the old password working", async () => {
  const { id } = await addUser("EMPLOYEE");
  const person = await loginAs("employee@test.dev");
  const { body } = await admin.post(`/api/admin/users/${id}/reset-password`).expect(200);
  await person.get("/api/auth/me").expect(401);
  await app().post("/api/auth/login").send({ email: "employee@test.dev", password: PASSWORD }).expect(401);
  await loginAs("employee@test.dev", body.temporaryPassword);
});

test("admins cannot lock themselves out", async () => {
  const change = (body: object) => admin.patch(`/api/admin/users/${adminId}`).send(body);
  await change({ role: "EMPLOYEE" }).expect(409);
  await change({ active: false }).expect(409);
  await admin.post(`/api/admin/users/${adminId}/reset-password`).expect(409);
  await change({ name: "New Name" }).expect(200);
});

test("two admins removing each other at once always leaves one", async () => {
  const other = await addUser("ADMIN", "other@test.dev");
  const second = await loginAs("other@test.dev");
  await Promise.all([
    admin.patch(`/api/admin/users/${other.id}`).send({ role: "EMPLOYEE" }),
    second.patch(`/api/admin/users/${adminId}`).send({ role: "EMPLOYEE" }),
  ]);
  expect(await db.user.count({ where: { role: "ADMIN", active: true } })).toBe(1);
});

test("teams need an active manager, who keeps the role while managing", async () => {
  const employee = await addUser("EMPLOYEE");
  const manager = await addUser("MANAGER");
  const addTeam = (body: object) => admin.post("/api/admin/teams").send(body);

  await addTeam({ name: "Design", managerId: employee.id }).expect(400);
  const { body } = await addTeam({ name: "Design", managerId: manager.id }).expect(201);
  expect(body.team).toMatchObject({ manager: { id: manager.id }, memberCount: 0 });
  expect((await addTeam({ name: "Design" }).expect(409)).body.error.fields).toHaveProperty("name");

  const demote = () => admin.patch(`/api/admin/users/${manager.id}`).send({ role: "EMPLOYEE" });
  expect((await demote().expect(409)).body.error.message).toMatch(/manages Design/);
  await admin.patch(`/api/admin/teams/${body.team.id}`).send({ managerId: null }).expect(200);
  await demote().expect(200);

  await admin.patch(`/api/admin/users/${employee.id}`).send({ teamId: body.team.id }).expect(200);
  const list = await admin.get("/api/admin/teams").expect(200);
  expect(list.body.teams).toMatchObject([{ name: "Design", manager: null, memberCount: 1 }]);
});

test("a manager cannot be given a team and demoted at the same moment", async () => {
  const manager = await addUser("MANAGER");
  for (let i = 0; i < 5; i++) {
    await db.user.update({ where: { id: manager.id }, data: { role: "MANAGER" } });
    await Promise.all([
      admin.post("/api/admin/teams").send({ name: `Team ${i}`, managerId: manager.id }),
      admin.patch(`/api/admin/users/${manager.id}`).send({ role: "EMPLOYEE" }),
    ]);
    const { role, managedTeams } = await db.user.findUniqueOrThrow({
      where: { id: manager.id },
      include: { managedTeams: true },
    });
    expect(role === "MANAGER" || managedTeams.length === 0).toBe(true);
    await db.team.updateMany({ data: { managerId: null } });
  }
});

test("limits are whole paise, can be removed, and list every category", async () => {
  const set = (maxTotalMinor: unknown, category = "MEALS") =>
    admin.put(`/api/admin/limits/${category}`).send({ maxTotalMinor });
  await set(150_000).expect(200);
  for (const bad of [0, -5, 10.5, "100", 3_000_000_000]) await set(bad).expect(400);
  await set(100, "YACHTS").expect(400);

  const { body } = await admin.get("/api/admin/limits").expect(200);
  expect(body.limits).toHaveLength(6);
  expect(body.limits).toContainEqual({ category: "MEALS", maxTotalMinor: 150_000 });
  await set(null).expect(200);
  expect(await db.categoryLimit.count()).toBe(0);
});

test("people are listed in pages", async () => {
  for (let i = 0; i < 21; i++) await addUser("EMPLOYEE", `person${i}@test.dev`);
  const first = await admin.get("/api/admin/users").expect(200);
  const second = await admin.get("/api/admin/users?page=2").expect(200);
  expect([first.body.users.length, second.body.users.length, first.body.totalPages]).toEqual([20, 2, 2]);
  const ids = [...first.body.users, ...second.body.users].map((user: { id: string }) => user.id);
  expect(new Set(ids).size).toBe(22);
  await admin.get("/api/admin/users?page=0").expect(400);
});

test("the API's database user cannot delete people or change tables", async () => {
  await expect(db.$executeRaw`DELETE FROM users`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`DROP TABLE users`).rejects.toThrow(/must be owner/);
  await expect(db.$executeRaw`UPDATE users SET email = 'UPPER@test.dev'`).rejects.toThrow(
    /users_email_lowercase/,
  );
});
