import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { receiptUploaded } from "@receiptflow/events";
import sharp from "sharp";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "../src/db.js";
import { createExpense, releaseStuckExpenses } from "../src/expenses/service.js";
import * as storage from "../src/expenses/storage.js";
import { addUser, app, emptyDatabase, loginAs } from "./helpers.js";

type Agent = Awaited<ReturnType<typeof loginAs>>;
let kavya: Agent;
let kavyaId: string;

beforeEach(async () => {
  vi.restoreAllMocks();
  await emptyDatabase();
  kavyaId = (await addUser("EMPLOYEE", "kavya@test.dev")).id;
  kavya = await loginAs("kavya@test.dev");
});
afterAll(() => db.$disconnect());

const picture = (width = 600, height = 900) =>
  sharp({ create: { width, height, channels: 3, background: "#fafafa" } });

const pdf = async (pages: number) => {
  const document = await PDFDocument.create();
  for (let i = 0; i < pages; i++) document.addPage();
  return Buffer.from(await document.save());
};

const upload = (agent: Agent, file: Buffer, name = "receipt.jpg") =>
  agent.post("/api/expenses").attach("receipt", file, name);

const storedFiles = () => {
  const folder = join(process.env.STORAGE_DIR ?? "", "receipts");
  return existsSync(folder) ? readdirSync(folder).length : 0;
};

test("uploading saves the expense, its history and one valid event together", async () => {
  const { body } = await upload(kavya, await picture().jpeg().toBuffer()).expect(201);
  expect(body.expense).toMatchObject({
    status: "PROCESSING",
    receipt: { mimeType: "image/jpeg", pageCount: 1 },
  });

  const events = await db.outboxEvent.findMany();
  expect(events).toHaveLength(1);
  const event = receiptUploaded.parse(events[0]?.payload);
  expect(event.expenseId).toBe(body.expense.id);
  expect(events[0]).toMatchObject({ key: body.expense.id, eventId: event.eventId, sentAt: null });

  const detail = await kavya.get(`/api/expenses/${body.expense.id}`).expect(200);
  expect(detail.body.expense.history).toMatchObject([
    { action: "UPLOADED", actor: { name: "Test EMPLOYEE" } },
  ]);
});

test("pictures are turned upright, made smaller and lose hidden details", async () => {
  const original = await picture(4000, 2000)
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Copyright: "secret-marker" }, IFD3: { GPSLatitude: "18/1 31/1 0/1" } })
    .jpeg()
    .toBuffer();
  expect(original.includes("secret-marker")).toBe(true);

  const { body } = await upload(kavya, original).expect(201);
  const file = await kavya.get(`/api/expenses/${body.expense.id}/receipt`).expect(200);
  expect(file.headers["content-type"]).toBe("image/jpeg");
  expect(file.headers["x-content-type-options"]).toBe("nosniff");
  const saved = file.body as Buffer;
  expect(saved.includes("secret-marker")).toBe(false);
  const details = await sharp(saved).metadata();
  expect([details.width, details.height, details.exif]).toEqual([1288, 2576, undefined]);
});

test("PNG, WebP and short PDF files are accepted", async () => {
  await upload(kavya, await picture().png().toBuffer(), "a.png").expect(201);
  await upload(kavya, await picture().webp().toBuffer(), "a.webp").expect(201);
  const { body } = await upload(kavya, await pdf(5), "a.pdf").expect(201);
  expect(body.expense.receipt).toEqual({ mimeType: "application/pdf", pageCount: 5 });
});

test("files are judged by their content, and refused ones leave nothing behind", async () => {
  const before = storedFiles();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>';
  const jpeg = await picture().jpeg().toBuffer();
  const refused: [Buffer, string, RegExp][] = [
    [Buffer.from("<html>not a picture</html>"), "receipt.jpg", /JPEG, PNG, WebP or PDF/],
    [Buffer.from(svg), "receipt.png", /JPEG, PNG, WebP or PDF/],
    [await picture().gif().toBuffer(), "receipt.jpg", /JPEG, PNG, WebP or PDF/],
    [jpeg.subarray(0, jpeg.length / 2), "receipt.jpg", /damaged/],
    [Buffer.from("%PDF-1.7 nonsense"), "receipt.pdf", /damaged/],
    [await pdf(6), "receipt.pdf", /6 pages/],
    [await picture(9000, 9000).png().toBuffer(), "huge.png", /JPEG, PNG|too large/],
    [Buffer.alloc(10 * 1024 * 1024 + 1), "receipt.jpg", /larger than 10 MB/],
  ];
  for (const [file, name, reason] of refused) {
    const { body } = await upload(kavya, file, name).expect(400);
    expect(body.error.fields.receipt).toMatch(reason);
  }
  await kavya.post("/api/expenses").expect(400);
  await kavya.post("/api/expenses").attach("other", jpeg, "a.jpg").expect(400);
  expect(await db.expense.count()).toBe(0);
  expect(await db.outboxEvent.count()).toBe(0);
  expect(storedFiles()).toBe(before);
});

test("if saving fails, neither the file nor half an expense is left", async () => {
  const before = storedFiles();
  const file = await picture().jpeg().toBuffer();
  // The file is stored, and then the database refuses the expense because this person does not exist.
  await expect(createExpense(randomUUID(), file)).rejects.toThrow();
  expect(storedFiles()).toBe(before);

  const save = storage.saveFile;
  vi.spyOn(storage, "saveFile").mockImplementation(async (key, data) => {
    await save(key, data);
    throw new Error("disk full");
  });
  await upload(kavya, file).expect(500);
  expect(await db.expense.count()).toBe(0);
  expect(await db.outboxEvent.count()).toBe(0);
  expect(storedFiles()).toBe(before);
});

test("nobody can see, open or delete someone else's receipt", async () => {
  const { body } = await upload(kavya, await picture().jpeg().toBuffer()).expect(201);
  const url = `/api/expenses/${body.expense.id}`;
  await addUser("EMPLOYEE", "other@test.dev");
  await addUser("MANAGER");
  await addUser("ADMIN");

  for (const email of ["other@test.dev", "manager@test.dev", "admin@test.dev"]) {
    const person = await loginAs(email);
    await person.get(url).expect(404);
    await person.get(`${url}/receipt`).expect(404);
    await person.delete(url).expect(404);
    expect((await person.get("/api/expenses").expect(200)).body.expenses).toEqual([]);
  }
  await app().get(url).expect(401);
  await app().get(`${url}/receipt`).expect(401);
  await app().post("/api/expenses").expect(401);
  await kavya.get(`${url}/receipt`).expect(200);
});

test("deleting removes the file but keeps the history, and only works before submitting", async () => {
  const before = storedFiles();
  const { body } = await upload(kavya, await picture().jpeg().toBuffer()).expect(201);
  const { id } = body.expense;
  await kavya.delete(`/api/expenses/${id}`).expect(204);
  await kavya.get(`/api/expenses/${id}`).expect(404);
  await kavya.get(`/api/expenses/${id}/receipt`).expect(404);
  await kavya.delete(`/api/expenses/${id}`).expect(404);
  expect(storedFiles()).toBe(before);
  const history = await db.auditEntry.findMany({ where: { expenseId: id }, orderBy: { createdAt: "asc" } });
  expect(history.map((entry) => entry.action)).toEqual(["UPLOADED", "DELETED"]);

  for (const status of ["SUBMITTED", "APPROVED", "REJECTED"] as const) {
    const kept = await db.expense.create({ data: { employeeId: kavyaId, status } });
    await kavya.delete(`/api/expenses/${kept.id}`).expect(409);
  }
});

test("two deletes at once record only one", async () => {
  const { body } = await upload(kavya, await picture().jpeg().toBuffer()).expect(201);
  const url = `/api/expenses/${body.expense.id}`;
  const results = await Promise.all([kavya.delete(url), kavya.delete(url), kavya.delete(url)]);
  expect(results.filter((result) => result.status === 204)).toHaveLength(1);
  expect(await db.auditEntry.count({ where: { action: "DELETED" } })).toBe(1);
});

test("a receipt nobody reads within five minutes is handed to the employee", async () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const add = (createdAt: Date, status: "PROCESSING" | "SUBMITTED") =>
    db.expense.create({ data: { employeeId: kavyaId, createdAt, status } });
  const stuck = await add(minutesAgo(6), "PROCESSING");
  const recent = await add(minutesAgo(4), "PROCESSING");
  const submitted = await add(minutesAgo(60), "SUBMITTED");

  await releaseStuckExpenses();
  await releaseStuckExpenses();
  const statusOf = async (id: string) => (await db.expense.findUniqueOrThrow({ where: { id } })).status;
  expect(await statusOf(stuck.id)).toBe("NEEDS_REVIEW");
  expect(await statusOf(recent.id)).toBe("PROCESSING");
  expect(await statusOf(submitted.id)).toBe("SUBMITTED");
  expect(await db.auditEntry.findMany()).toMatchObject([
    { expenseId: stuck.id, action: "READING_TIMED_OUT", actorId: null },
  ]);
});

test("expenses are listed newest first, in pages, and can be filtered", async () => {
  await db.expense.createMany({
    data: Array.from({ length: 21 }, (_, i) => ({
      employeeId: kavyaId,
      createdAt: new Date(Date.UTC(2026, 0, 1 + i)),
      status: i === 0 ? ("NEEDS_REVIEW" as const) : ("PROCESSING" as const),
    })),
  });
  await db.expense.create({ data: { employeeId: kavyaId, status: "DELETED" } });
  const first = (await kavya.get("/api/expenses").expect(200)).body;
  const second = (await kavya.get("/api/expenses?page=2").expect(200)).body;
  expect([first.expenses.length, second.expenses.length, first.total]).toEqual([20, 1, 21]);
  expect(first.expenses[0].createdAt).toBe("2026-01-21T00:00:00.000Z");
  expect((await kavya.get("/api/expenses?status=NEEDS_REVIEW").expect(200)).body.total).toBe(1);
  await kavya.get("/api/expenses?status=DELETED").expect(400);
});

test("the history cannot be changed or removed by the API's database user", async () => {
  await upload(kavya, await picture().jpeg().toBuffer()).expect(201);
  await expect(db.$executeRaw`UPDATE audit_log SET action = 'X'`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`DELETE FROM audit_log`).rejects.toThrow(/permission denied/);
  await expect(db.$executeRaw`DELETE FROM expenses`).rejects.toThrow(/permission denied/);
});

test("stored file names cannot point outside the storage folder", async () => {
  await expect(async () => storage.readStoredFile("../../.env")).rejects.toThrow(
    /outside the storage folder/,
  );
});
