import { randomUUID } from "node:crypto";
import type { ReceiptExtracted, ReceiptFields } from "@receiptflow/events";
import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import { handleResult } from "../src/expenses/results.js";
import type { ExpenseStatus } from "../src/generated/prisma/client.js";
import { addUser, emptyDatabase, loginAs } from "./helpers.js";

type Agent = Awaited<ReturnType<typeof loginAs>>;
let kavya: Agent;
let kavyaId: string;

beforeEach(async () => {
  await emptyDatabase();
  kavyaId = (await addUser("EMPLOYEE", "kavya@test.dev")).id;
  kavya = await loginAs("kavya@test.dev");
});
afterAll(() => db.$disconnect());

const FIELDS: ReceiptFields = {
  merchant: "City Stationers",
  purchasedOn: "2026-12-20",
  currency: "INR",
  total: "1180.05",
  tax: null,
  category: "OFFICE_SUPPLIES",
};
const DETAILS = {
  merchant: "City Stationers",
  purchasedOn: "2026-12-20",
  currency: "INR",
  totalMinor: 118_005,
  taxMinor: null,
  category: "OFFICE_SUPPLIES",
};

const addExpense = (status: ExpenseStatus = "PROCESSING") =>
  db.expense.create({ data: { employeeId: kavyaId, status } });

const send = (topic: string, value: object) =>
  handleResult({ topic, key: "k", value: JSON.stringify(value) });
const sendResult = (
  expenseId: string,
  data: Partial<ReceiptExtracted["data"]> = {},
  eventId = randomUUID(),
) =>
  send("receipt.extracted.v1", {
    eventId,
    type: "receipt.extracted.v1",
    occurredAt: new Date().toISOString(),
    expenseId,
    data: {
      status: "ok",
      model: "m",
      fields: FIELDS,
      inputTokens: 9,
      outputTokens: 3,
      durationMs: 5,
      ...data,
    },
  });
const sendDeadLetter = (event: unknown, eventId = randomUUID()) =>
  send("receipt.uploaded.dlq.v1", {
    eventId,
    failedAt: new Date().toISOString(),
    topic: "receipt.uploaded.v1",
    error: "The AI key was refused",
    event,
  });
const uploadedEvent = (expenseId: string) => ({
  eventId: randomUUID(),
  type: "receipt.uploaded.v1",
  occurredAt: new Date().toISOString(),
  expenseId,
  data: { fileKey: "receipts/a.jpg", mimeType: "image/jpeg", pageCount: 1 },
});

const view = async (id: string) =>
  (await kavya.get(`/api/expenses/${id}`).expect(200)).body.expense as { history: { action: string }[] };
const actions = (expense: Awaited<ReturnType<typeof view>>) => expense.history.map((entry) => entry.action);

test("a reading fills in the details and asks the employee to check them", async () => {
  const { id } = await addExpense();
  await sendResult(id);
  const expense = await view(id);
  expect(expense).toMatchObject({ status: "NEEDS_REVIEW", lastReading: "OK", ...DETAILS });
  expect(actions(expense)).toEqual(["READ"]);
  expect(await db.extraction.findMany()).toMatchObject([{ status: "OK", fields: FIELDS, inputTokens: 9 }]);
});

test("the same event delivered twice, even at the same moment, counts once", async () => {
  const { id } = await addExpense();
  const eventId = randomUUID();
  await Promise.all([sendResult(id, {}, eventId), sendResult(id, {}, eventId)]);
  await sendResult(id, {}, eventId);
  expect(await db.extraction.count()).toBe(1);
  expect(actions(await view(id))).toEqual(["READ"]);
});

test("a failed reading lets the employee type the details", async () => {
  const { id } = await addExpense();
  await sendResult(id, { status: "failed", error: "busy" } as never);
  const expense = await view(id);
  expect(expense).toMatchObject({ status: "NEEDS_REVIEW", lastReading: "FAILED", merchant: null });
  await kavya.patch(`/api/expenses/${id}`).send(DETAILS).expect(204);
  expect(await view(id)).toMatchObject(DETAILS);
});

test("a late reading helps an untouched expense, but never replaces what the employee saved", async () => {
  const untouched = await addExpense("NEEDS_REVIEW");
  await sendResult(untouched.id);
  expect(await view(untouched.id)).toMatchObject(DETAILS);

  const edited = await addExpense("NEEDS_REVIEW");
  const typed = { ...DETAILS, merchant: "Typed by hand", totalMinor: 5_000 };
  await kavya.patch(`/api/expenses/${edited.id}`).send(typed).expect(204);
  await sendResult(edited.id);
  expect(await view(edited.id)).toMatchObject(typed);
  expect(await db.extraction.count({ where: { expenseId: edited.id } })).toBe(1);

  for (const status of ["SUBMITTED", "APPROVED", "DELETED"] as const) {
    const { id } = await addExpense(status);
    await sendResult(id);
    expect(await db.expense.findUniqueOrThrow({ where: { id } })).toMatchObject({ status, merchant: null });
  }
});

test("results that make no sense are skipped instead of blocking the others", async () => {
  await handleResult({ topic: "receipt.extracted.v1", key: "k", value: "not json" });
  await send("receipt.extracted.v1", { type: "receipt.extracted.v1" });
  await send("receipt.uploaded.dlq.v1", {});
  await sendResult(randomUUID());
  expect(await db.extraction.count()).toBe(0);
  expect(await db.failedJob.count()).toBe(0);
});

test("saving details records exactly what changed, and who did it", async () => {
  const { id } = await addExpense();
  await sendResult(id);
  await kavya
    .patch(`/api/expenses/${id}`)
    .send({ ...DETAILS, totalMinor: 118_000, taxMinor: 18_000 })
    .expect(204);
  await kavya
    .patch(`/api/expenses/${id}`)
    .send({ ...DETAILS, totalMinor: 118_000, taxMinor: 18_000 })
    .expect(204);
  const edits = await db.auditEntry.findMany({ where: { action: "EDITED" } });
  expect(edits).toMatchObject([
    {
      actorId: kavyaId,
      before: { totalMinor: 118_005, taxMinor: null },
      after: { totalMinor: 118_000, taxMinor: 18_000 },
    },
  ]);
});

test("details are checked, and only the owner can change them while reviewing", async () => {
  const { id } = await addExpense("NEEDS_REVIEW");
  const url = `/api/expenses/${id}`;
  const bad = {
    merchant: " ",
    purchasedOn: "2026-02-30",
    currency: "RUPEES",
    totalMinor: 10.5,
    taxMinor: -1,
    category: "YACHTS",
  };
  const { body } = await kavya.patch(url).send(bad).expect(400);
  expect(Object.keys(body.error.fields).sort()).toEqual(Object.keys(bad).sort());

  await addUser("ADMIN");
  await (await loginAs("admin@test.dev")).patch(url).send(DETAILS).expect(404);
  for (const status of ["PROCESSING", "SUBMITTED", "APPROVED", "REJECTED"] as const) {
    const other = await addExpense(status);
    await kavya.patch(`/api/expenses/${other.id}`).send(DETAILS).expect(409);
  }
});

test("an admin can try a failed job again, once, without seeing the receipt", async () => {
  await addUser("ADMIN");
  const admin = await loginAs("admin@test.dev");
  const { id: expenseId } = await addExpense("NEEDS_REVIEW");
  const event = uploadedEvent(expenseId);
  const jobId = randomUUID();
  await sendDeadLetter(event, jobId);
  await sendDeadLetter(event, jobId);

  const list = await admin.get("/api/admin/failed-jobs").expect(200);
  expect(list.body).toMatchObject({ total: 1, jobs: [{ id: jobId, error: "The AI key was refused" }] });
  expect(JSON.stringify(list.body)).not.toContain(event.data.fileKey);

  const retry = () => admin.post(`/api/admin/failed-jobs/${jobId}/retry`);
  const results = await Promise.all([retry(), retry()]);
  expect(results.map((result) => result.status).sort()).toEqual([204, 404]);

  const [waiting, ...others] = await db.outboxEvent.findMany();
  expect(others).toEqual([]);
  expect(waiting).toMatchObject({ topic: "receipt.uploaded.v1", key: expenseId });
  expect(waiting!.payload).toMatchObject({ expenseId, data: event.data });
  expect(waiting!.eventId).not.toBe(event.eventId);
  expect((await admin.get("/api/admin/failed-jobs")).body.total).toBe(0);
});

test("a job that cannot be tried again stays until an admin removes it", async () => {
  await addUser("ADMIN");
  const admin = await loginAs("admin@test.dev");
  const deleted = await addExpense("DELETED");
  const jobs = [randomUUID(), randomUUID()];
  await sendDeadLetter(uploadedEvent(deleted.id), jobs[0]);
  await sendDeadLetter("not json", jobs[1]);
  for (const id of jobs) {
    await admin.post(`/api/admin/failed-jobs/${id}/retry`).expect(409);
    await admin.delete(`/api/admin/failed-jobs/${id}`).expect(204);
    await admin.delete(`/api/admin/failed-jobs/${id}`).expect(404);
  }
  expect(await db.outboxEvent.count()).toBe(0);
});
