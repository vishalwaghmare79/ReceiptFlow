import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { receiptExtracted, receiptUploaded } from "@receiptflow/events";
import { Client } from "pg";
import sharp from "sharp";
import { afterAll, beforeEach, expect, test } from "vitest";
import { config } from "../src/config.js";
import { db } from "../src/db.js";
import { SHOP_NAMES, drawReceipt, preparedFields } from "../src/demo/receipts.js";
import { files } from "../src/expenses/files.js";
import { handleResult } from "../src/expenses/results.js";
import { removeOldDemos } from "../src/expenses/service.js";
import { firstAdmin } from "../src/firstAdmin.js";
import { addExpenseIn, addUser, app, emptyDatabase, loginAs } from "./helpers.js";

type Agent = ReturnType<typeof app>;
interface Row {
  id: string;
  status: string;
}

beforeEach(async () => {
  config.DEMO = true;
  await emptyDatabase();
});
afterAll(() => db.$disconnect());

const start = async (role: "EMPLOYEE" | "MANAGER") => {
  const agent = app();
  const { body } = await agent.post("/api/demo").send({ role }).expect(201);
  expect(body.user).toMatchObject({ role, isDemo: true, mustChangePassword: false });
  return agent;
};
const expensesOf = async (agent: Agent, path = "/api/expenses") =>
  (await agent.get(path).expect(200)).body.expenses as Row[];

// Does what the AI worker does with a saved result.
const passOnResult = async (expenseId: string) => {
  const { payload } = await db.outboxEvent.findFirstOrThrow({ where: { key: expenseId } });
  const event = receiptUploaded.parse(payload);
  const saved = await files.read(`results/${event.eventId}.json`);
  const result = receiptExtracted.parse(JSON.parse(String(saved)));
  await handleResult({ topic: result.type, key: expenseId, value: JSON.stringify(result) });
  return event.eventId;
};

test("a visitor adds a receipt as the employee and approves it as the manager", async () => {
  const visitor = await start("EMPLOYEE");
  const offered = (await visitor.get("/api/demo/receipts").expect(200)).body.receipts;
  expect(offered).toHaveLength(3);

  const { body } = await visitor.post("/api/demo/receipts/stationery").expect(201);
  const url = `/api/expenses/${body.expense.id}`;
  expect((await visitor.get(url).expect(200)).body.expense.status).toBe("PROCESSING");
  const eventId = await passOnResult(body.expense.id as string);
  expect(existsSync(join(process.env.STORAGE_DIR ?? "", "results", `${eventId}.json`))).toBe(false);
  expect((await visitor.get(url).expect(200)).body.expense).toMatchObject({
    status: "NEEDS_REVIEW",
    merchant: "Kaveri Stationers",
    totalMinor: 118_000,
    taxMinor: 18_000,
  });
  await visitor.post(`${url}/submit`).expect(204);

  const { body: switched } = await visitor.post("/api/demo/switch").expect(200);
  expect(switched.user).toMatchObject({ role: "MANAGER", isDemo: true });
  await visitor.post(`${url}/approve`).expect(204);
  await visitor.post("/api/demo/switch").expect(200);
  expect((await visitor.get(url).expect(200)).body.expense.status).toBe("APPROVED");
});

test("the harder receipts behave as described", async () => {
  const visitor = await start("EMPLOYEE");
  const add = async (shop: string) => {
    const { id } = (await visitor.post(`/api/demo/receipts/${shop}`).expect(201)).body.expense as Row;
    await passOnResult(id);
    return `/api/expenses/${id}`;
  };
  const taxi = await add("taxi");
  const refused = await visitor.post(`${taxi}/submit`).expect(400);
  expect(Object.keys(refused.body.error.fields)).toEqual(["purchasedOn"]);

  const dinner = await add("dinner");
  await visitor.post(`${dinner}/submit`).expect(204);
  const { warnings } = (await visitor.get(dinner).expect(200)).body.expense as {
    warnings: { code: string }[];
  };
  expect(warnings.map(({ code }) => code)).toEqual(["SAME_FILE", "OVER_LIMIT"]);
  await visitor.post("/api/demo/receipts/unknown").expect(404);
});

test("every sample expense opens with its receipt, and the lists look lived in", async () => {
  const manager = await start("MANAGER");
  expect(await expensesOf(manager, "/api/approvals")).toHaveLength(4);
  const all = await expensesOf(manager, "/api/company-expenses");
  expect(all.length).toBe(17);
  for (const { id } of all) {
    const { expense } = (await manager.get(`/api/expenses/${id}`).expect(200)).body;
    expect(expense.warnings.length).toBeLessThan(2);
    const picture = await manager.get(`/api/expenses/${id}/receipt`).expect(200);
    expect(picture.headers["content-type"]).toMatch(/^image\/svg\+xml/);
    expect(String(picture.body)).toContain(expense.merchant);
  }
});

test("visitors never see each other, and the real company never sees a demo", async () => {
  const first = await start("MANAGER");
  const second = await start("MANAGER");
  await addUser("ADMIN");
  const real = await addUser("EMPLOYEE", "real@test.dev");
  const realExpense = await addExpenseIn("SUBMITTED", real.id);
  const admin = await loginAs("admin@test.dev");

  const mine = await expensesOf(first, "/api/company-expenses");
  const others = [...(await expensesOf(second, "/api/company-expenses")).map(({ id }) => id), realExpense.id];
  expect(mine.some(({ id }) => others.includes(id))).toBe(false);
  for (const id of others) {
    await first.get(`/api/expenses/${id}`).expect(404);
    await first.get(`/api/expenses/${id}/receipt`).expect(404);
    await first.post(`/api/expenses/${id}/approve`).expect(404);
  }

  expect((await expensesOf(admin, "/api/company-expenses")).map(({ id }) => id)).toEqual([realExpense.id]);
  expect((await expensesOf(admin, "/api/approvals")).map(({ id }) => id)).toEqual([realExpense.id]);
  expect((await admin.get("/api/company-expenses/totals").expect(200)).body.totals).toMatchObject([
    { count: 1 },
  ]);
  await admin.get(`/api/expenses/${mine[0]?.id}`).expect(404);
  expect((await admin.get("/api/admin/users").expect(200)).body.total).toBe(2);
  expect((await admin.get("/api/admin/teams").expect(200)).body).toEqual({ teams: [], managers: [] });

  const person = await db.user.findFirstOrThrow({ where: { demoId: { not: null }, role: "MANAGER" } });
  await admin.patch(`/api/admin/users/${person.id}`).send({ name: "X" }).expect(404);
  await admin.post(`/api/admin/users/${person.id}/reset-password`).expect(404);
  const team = await db.team.findFirstOrThrow();
  await admin.patch(`/api/admin/teams/${team.id}`).send({ name: "X" }).expect(404);
  await admin.post("/api/admin/teams").send({ name: "Sales", managerId: person.id }).expect(400);
});

test("a real submission is not compared with demo receipts", async () => {
  await start("EMPLOYEE");
  const sample = await db.expense.findFirstOrThrow({
    where: { status: "APPROVED" },
    include: { receipt: true },
  });
  const real = await addUser("EMPLOYEE");
  const { id } = await db.expense.create({
    data: {
      employeeId: real.id,
      status: "NEEDS_REVIEW",
      merchant: sample.merchant,
      purchasedOn: sample.purchasedOn,
      currency: "INR",
      totalMinor: sample.totalMinor,
      category: "OTHER",
      receipt: {
        create: {
          fileKey: `receipts/${randomUUID()}.jpg`,
          fileHash: sample.receipt!.fileHash,
          mimeType: "image/jpeg",
          pageCount: 1,
        },
      },
    },
  });
  const agent = await loginAs("employee@test.dev");
  await agent.post(`/api/expenses/${id}/submit`).expect(204);
  expect((await agent.get(`/api/expenses/${id}`)).body.expense.warnings).toEqual([]);
});

test("a demo has no way to an admin, a password, the AI service or private uploads", async () => {
  for (const role of ["EMPLOYEE", "MANAGER"] as const) {
    const visitor = await start(role);
    await visitor.get("/api/admin/users").expect(403);
    await visitor
      .post("/api/auth/password")
      .send({ currentPassword: "none", newPassword: "long enough password" })
      .expect(403);
    const picture = await sharp({ create: { width: 9, height: 9, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    await visitor.post("/api/expenses").attach("receipt", picture, "a.png").expect(403);
  }
  await app().post("/api/demo").send({ role: "ADMIN" }).expect(400);
  for (const { email } of await db.user.findMany()) {
    for (const password of ["none", " "]) {
      await app().post("/api/auth/login").send({ email, password }).expect(401);
    }
  }
  await expect(
    db.user.updateMany({ where: { demoId: { not: null } }, data: { role: "ADMIN" } }),
  ).rejects.toThrow(/demos_have_no_admin/);
});

test("ordinary accounts cannot use the demo's shortcuts, and it can be turned off", async () => {
  await addUser("EMPLOYEE");
  const employee = await loginAs("employee@test.dev");
  await employee.post("/api/demo/switch").expect(404);
  await employee.get("/api/demo/receipts").expect(404);
  await employee.post("/api/demo/receipts/stationery").expect(404);
  await app().post("/api/demo/switch").expect(401);

  config.DEMO = false;
  expect((await app().get("/api/demo").expect(200)).body).toEqual({ enabled: false });
  await app().post("/api/demo").send({ role: "MANAGER" }).expect(404);
  expect(await db.demo.count()).toBe(0);
});

test("old demos are deleted completely, and nothing else is touched", async () => {
  const visitor = await start("EMPLOYEE");
  await visitor.post("/api/demo/receipts/stationery").expect(201);
  const [old] = await db.demo.findMany();
  const recent = await start("MANAGER");
  const real = await addUser("EMPLOYEE", "real@test.dev");
  const kept = await addExpenseIn("REJECTED", real.id);
  await db.auditEntry.create({ data: { expenseId: kept.id, action: "UPLOADED" } });

  await removeOldDemos();
  expect(await db.demo.count()).toBe(2);
  const owner = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await owner.connect();
  await owner.query("UPDATE demos SET created_at = now() - interval '25 hours' WHERE id = $1", [old?.id]);
  await owner.end();
  await removeOldDemos();

  await visitor.get("/api/auth/me").expect(401);
  expect(await db.demo.count()).toBe(1);
  expect(await expensesOf(recent, "/api/company-expenses")).toHaveLength(17);
  expect(await db.expense.count()).toBe(18 + 1);
  expect(await db.receipt.count()).toBe(18);
  expect(await db.team.count()).toBe(1);
  expect(await db.outboxEvent.count()).toBe(0);
  expect(await db.auditEntry.count({ where: { expenseId: kept.id } })).toBe(1);
  // History still cannot be deleted directly.
  await expect(db.$executeRaw`DELETE FROM audit_log`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`DELETE FROM demos`).rejects.toThrow(/permission denied/);
});

test("demos do not stop the first admin from being created, and team names stay different", async () => {
  await start("MANAGER");
  expect(await firstAdmin({ email: "first@test.dev", password: "temporary one" })).toBe("created");
  await db.team.create({ data: { name: "Engineering" } });
  await expect(db.team.create({ data: { name: "Engineering" } })).rejects.toThrow(/Unique constraint/);
});

test("what is printed on each drawn receipt matches its prepared result", () => {
  for (const name of SHOP_NAMES) {
    const picture = drawReceipt(name, "2026-12-20");
    const fields = preparedFields(name, "2026-12-20");
    expect(picture).toContain(fields.merchant);
    expect(picture).toContain(`INR ${fields.total}`);
    expect(picture).toContain(`>${fields.tax}<`);
    expect(picture).toContain("20 December 2026");
    expect(fields.purchasedOn).toBe(name === "taxi" ? null : "2026-12-20");
  }
});
