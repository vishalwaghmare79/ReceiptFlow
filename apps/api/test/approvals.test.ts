import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import { addUser, emptyDatabase, loginAs } from "./helpers.js";

type Agent = Awaited<ReturnType<typeof loginAs>>;
type User = Awaited<ReturnType<typeof addUser>>;

let kavya: User, ravi: User, arjun: User, sara: User, meera: User;
let teamId: string;
const as: Record<string, Agent> = {};

const inTimeZone = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });

const details = {
  merchant: "City Stationers",
  purchasedOn: inTimeZone(3),
  currency: "INR",
  totalMinor: 118_000,
  taxMinor: 18_000,
  category: "OFFICE_SUPPLIES",
};

// An expense whose receipt was read already, so each test starts where the employee checks it.
const addExpense = async (
  employeeId: string,
  {
    fileHash = randomUUID(),
    ...changes
  }: Partial<Prisma.ExpenseUncheckedCreateInput> & { fileHash?: string } = {},
) => {
  const { id } = await db.expense.create({
    data: {
      employeeId,
      status: "NEEDS_REVIEW",
      ...details,
      category: "OFFICE_SUPPLIES",
      ...changes,
      purchasedOn: changes.purchasedOn === undefined ? new Date(details.purchasedOn) : changes.purchasedOn,
      receipt: {
        create: { fileKey: `receipts/${randomUUID()}.jpg`, fileHash, mimeType: "image/jpeg", pageCount: 1 },
      },
    },
  });
  return id;
};

const submitted = async (owner: User, changes?: Parameters<typeof addExpense>[1]) => {
  const id = await addExpense(owner.id, changes);
  await as[owner.email]!.post(`/api/expenses/${id}/submit`).expect(204);
  return id;
};
interface Opened {
  status: string;
  canDecide: boolean;
  warnings: { code: string }[];
  history: { action: string }[];
}
const open = async (user: User, id: string): Promise<Opened> =>
  (await as[user.email]!.get(`/api/expenses/${id}`).expect(200)).body.expense as Opened;
const waiting = async (user: User): Promise<string[]> =>
  ((await as[user.email]!.get("/api/approvals").expect(200)).body.expenses as { id: string }[]).map(
    ({ id }) => id,
  );
const post = (user: User, id: string, action: string, body?: object) =>
  as[user.email]!.post(`/api/expenses/${id}/${action}`).send(body);

beforeEach(async () => {
  await emptyDatabase();
  arjun = await addUser("MANAGER", "arjun@test.dev", { name: "Arjun" });
  sara = await addUser("MANAGER", "sara@test.dev", { name: "Sara" });
  meera = await addUser("ADMIN", "meera@test.dev", { name: "Meera" });
  teamId = (await db.team.create({ data: { name: "Engineering", managerId: arjun.id } })).id;
  const sales = await db.team.create({ data: { name: "Sales", managerId: sara.id } });
  kavya = await addUser("EMPLOYEE", "kavya@test.dev", { name: "Kavya", teamId });
  ravi = await addUser("EMPLOYEE", "ravi@test.dev", { name: "Ravi", teamId: sales.id });
  for (const { email } of [arjun, sara, meera, kavya, ravi]) as[email] = await loginAs(email);
});
afterAll(() => db.$disconnect());

test("an expense goes from the employee to their manager, who approves it", async () => {
  const id = await submitted(kavya);
  expect(await open(kavya, id)).toMatchObject({
    status: "SUBMITTED",
    isOwn: true,
    canDecide: false,
    manager: "Arjun",
  });
  expect(await waiting(arjun)).toEqual([id]);
  expect(await open(arjun, id)).toMatchObject({
    ...details,
    isOwn: false,
    canDecide: true,
    employee: { name: "Kavya" },
    warnings: [],
  });

  await post(arjun, id, "approve").expect(204);
  expect(await waiting(arjun)).toEqual([]);
  const done = await open(kavya, id);
  expect(done).toMatchObject({ status: "APPROVED", decidedBy: { name: "Arjun" }, rejectReason: null });
  expect(done.history.map(({ action }) => action)).toEqual(["SUBMITTED", "APPROVED"]);
});

test("a rejection needs a reason, and the employee sees it", async () => {
  const id = await submitted(kavya);
  for (const body of [undefined, { reason: "   " }, { reason: "x".repeat(501) }]) {
    const res = await post(arjun, id, "reject", body).expect(400);
    if (body) expect(res.body.error.fields.reason).toBeTruthy();
  }
  await post(arjun, id, "reject", { reason: " Personal purchase " }).expect(204);
  expect(await open(kavya, id)).toMatchObject({ status: "REJECTED", rejectReason: "Personal purchase" });
});

test("missing details are named, and a submitted expense cannot be changed any more", async () => {
  const empty = await addExpense(kavya.id, {
    merchant: null,
    purchasedOn: null,
    totalMinor: null,
    taxMinor: null,
  });
  const res = await post(kavya, empty, "submit").expect(400);
  expect(Object.keys(res.body.error.fields)).toEqual(["merchant", "purchasedOn", "totalMinor"]);
  const reading = await addExpense(kavya.id, { status: "PROCESSING" });
  await post(kavya, reading, "submit").expect(409);

  const id = await submitted(kavya);
  await post(kavya, id, "submit").expect(409);
  await as[kavya.email]!.patch(`/api/expenses/${id}`).send(details).expect(409);
  await as[kavya.email]!.delete(`/api/expenses/${id}`).expect(409);
});

test("only the right person can see and decide", async () => {
  const draft = await addExpense(kavya.id);
  for (const other of [arjun, meera, ravi]) {
    await as[other.email]!.get(`/api/expenses/${draft}`).expect(404);
    await as[other.email]!.get(`/api/expenses/${draft}/receipt`).expect(404);
    await post(other, draft, "submit").expect(404);
    await post(other, draft, "approve").expect(404);
  }

  const id = await submitted(kavya);
  for (const outsider of [sara, ravi]) {
    await as[outsider.email]!.get(`/api/expenses/${id}`).expect(404);
    await post(outsider, id, "approve").expect(404);
    await post(outsider, id, "reject", { reason: "No" }).expect(404);
  }
  await post(kavya, id, "approve").expect(403);
  await as[kavya.email]!.get("/api/approvals").expect(403);
  // An admin can look, but this team has a manager to decide.
  expect(await open(meera, id)).toMatchObject({ canDecide: false });
  await post(meera, id, "approve").expect(403);
  // Seeing it is not enough to change it.
  await as[arjun.email]!.patch(`/api/expenses/${id}`).send(details).expect(404);
  await as[arjun.email]!.delete(`/api/expenses/${id}`).expect(404);
  expect(await waiting(sara)).toEqual([]);
  expect(await waiting(meera)).toEqual([]);
});

test("an admin decides for managers, for teams without one, and never on their own", async () => {
  const other = await addUser("ADMIN", "omar@test.dev", { name: "Omar" });
  as[other.email] = await loginAs(other.email);
  const nobody = await addUser("EMPLOYEE", "nina@test.dev", { name: "Nina" });
  as[nobody.email] = await loginAs(nobody.email);
  // Even inside the team he manages, Arjun does not decide on his own expense.
  await db.user.update({ where: { id: arjun.id }, data: { teamId } });

  const fromManager = await submitted(arjun);
  const withoutTeam = await submitted(nobody);
  const fromAdmin = await submitted(meera);
  expect(await waiting(arjun)).toEqual([]);
  expect(await waiting(meera)).toEqual([fromManager, withoutTeam]);
  expect(await waiting(other)).toEqual([fromManager, withoutTeam, fromAdmin]);

  await post(arjun, fromManager, "approve").expect(403);
  await post(meera, fromAdmin, "approve").expect(403);
  await post(meera, fromManager, "approve").expect(204);
  await post(other, fromAdmin, "approve").expect(204);

  // Without a manager, the team's waiting expenses move to the admins.
  const orphan = await submitted(kavya);
  await db.team.update({ where: { id: teamId }, data: { managerId: null } });
  await post(arjun, orphan, "approve").expect(404);
  expect(await open(meera, orphan)).toMatchObject({ canDecide: true, manager: null });
  await post(meera, orphan, "approve").expect(204);
});

test("the list of waiting expenses and the right to decide always agree", async () => {
  const omar = await addUser("ADMIN", "omar@test.dev", { name: "Omar" });
  as[omar.email] = await loginAs(omar.email);
  const people = [kavya, ravi, arjun, sara, meera, omar];
  const ids = [];
  for (const person of people) ids.push(await submitted(person));
  for (const user of [arjun, sara, meera, omar]) {
    const listed = await waiting(user);
    for (const id of ids) {
      const res = await as[user.email]!.get(`/api/expenses/${id}`);
      expect(res.body.expense?.canDecide ?? false, `${user.name} and ${id}`).toBe(listed.includes(id));
    }
  }
});

test("when two people decide at the same moment, exactly one wins and the other learns what happened", async () => {
  const omar = await addUser("ADMIN", "omar@test.dev", { name: "Omar" });
  as[omar.email] = await loginAs(omar.email);
  for (let round = 0; round < 8; round++) {
    const id = await submitted(arjun);
    const [yes, no] = await Promise.all([
      post(meera, id, "approve"),
      post(omar, id, "reject", { reason: "Not needed" }),
    ]);
    expect([yes.status, no.status].sort()).toEqual([204, 409]);
    const loser = yes.status === 409 ? yes : no;
    expect(loser.body.error.message).toMatch(
      /^(Meera already approved|Omar already rejected) this expense\.$/,
    );

    const saved = await db.expense.findUniqueOrThrow({ where: { id }, include: { history: true } });
    expect(saved.status).toBe(yes.status === 204 ? "APPROVED" : "REJECTED");
    expect(saved.history.filter(({ action }) => action !== "SUBMITTED")).toHaveLength(1);
  }
});

test("saving and submitting at the same moment never lets unseen changes through", async () => {
  for (let round = 0; round < 8; round++) {
    const id = await addExpense(kavya.id);
    const [saving, submitting] = await Promise.all([
      as[kavya.email]!.patch(`/api/expenses/${id}`).send({ ...details, merchant: null }),
      post(kavya, id, "submit"),
    ]);
    // Whichever comes first makes the other one fail.
    expect([saving.status, submitting.status]).toSatisfy(
      ([save, send]: number[]) => (save === 204 && send === 400) || (save === 409 && send === 204),
    );
  }
});

test("each problem gives its own warning, and a clean expense gives none", async () => {
  await db.categoryLimit.create({ data: { category: "MEALS", maxTotalMinor: 100_000 } });
  const codes = async (changes: Parameters<typeof addExpense>[1]) =>
    (await open(arjun, await submitted(kavya, { merchant: randomUUID(), ...changes }))).warnings;

  expect(await codes({})).toEqual([]);
  expect(await codes({ category: "MEALS", totalMinor: 100_000 })).toEqual([]);
  expect(await codes({ category: "MEALS", totalMinor: 100_001 })).toEqual([
    { code: "OVER_LIMIT", limitMinor: 100_000 },
  ]);
  expect(await codes({ category: "MEALS", currency: "USD" })).toEqual([{ code: "LIMIT_NOT_CHECKED" }]);
  expect(await codes({ purchasedOn: new Date(inTimeZone(0)) })).toEqual([]);
  expect(await codes({ purchasedOn: new Date(inTimeZone(-1)) })).toEqual([{ code: "FUTURE_DATE" }]);
  expect(await codes({ purchasedOn: new Date(inTimeZone(90)) })).toEqual([]);
  expect(await codes({ purchasedOn: new Date(inTimeZone(91)) })).toEqual([{ code: "OLD_DATE" }]);
  expect(await codes({ taxMinor: 118_001 })).toEqual([{ code: "TAX_ABOVE_TOTAL" }]);
  expect(await codes({ taxMinor: null })).toEqual([]);
});

test("repeated receipts are noticed, but the link is only for people who may open it", async () => {
  await addExpense(kavya.id, { fileHash: "same" });
  const first = await submitted(kavya, { fileHash: "same" });
  expect((await open(arjun, first)).warnings).toEqual([]);

  const again = await submitted(kavya, { fileHash: "same" });
  expect((await open(arjun, again)).warnings).toEqual([{ code: "SAME_FILE", expenseId: first }]);

  const elsewhere = await submitted(ravi, { merchant: "CITY stationers" });
  expect((await open(sara, elsewhere)).warnings).toEqual([{ code: "SAME_DETAILS", expenseId: null }]);
  expect((await open(meera, elsewhere)).warnings).toEqual([{ code: "SAME_DETAILS", expenseId: again }]);
});

test("two copies submitted together still find each other", async () => {
  for (let round = 0; round < 5; round++) {
    const shared = { fileHash: randomUUID(), merchant: randomUUID() };
    const ids = [await addExpense(kavya.id, shared), await addExpense(kavya.id, shared)];
    await Promise.all(ids.map((id) => post(kavya, id, "submit").expect(204)));
    const found = await Promise.all(ids.map((id) => open(arjun, id)));
    expect(found.map(({ warnings }) => warnings.length).sort()).toEqual([0, 1]);
  }
});

test("the manager sees what the employee corrected", async () => {
  const id = await addExpense(kavya.id);
  await as[kavya.email]!.patch(`/api/expenses/${id}`)
    .send({ ...details, totalMinor: 981_000 })
    .expect(204);
  await post(kavya, id, "submit").expect(204);
  const { history } = await open(arjun, id);
  expect(history[0]).toMatchObject({
    action: "EDITED",
    before: { totalMinor: 118_000 },
    after: { totalMinor: 981_000 },
  });
});

test("the database itself refuses to break the main rules", async () => {
  const id = await submitted(kavya);
  const owner = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await owner.connect();
  const change = (set: string, ...values: unknown[]) =>
    owner.query(`UPDATE expenses SET ${set} WHERE id = $1`, [id, ...values]);
  try {
    await expect(change("status = 'APPROVED'")).rejects.toThrow(/decisions_have_a_decider/);
    await expect(
      change("status = 'APPROVED', decided_at = now(), decided_by = $2", kavya.id),
    ).rejects.toThrow(/nobody_decides_on_their_own/);
    await expect(
      change("status = 'REJECTED', decided_at = now(), decided_by = $2", arjun.id),
    ).rejects.toThrow(/rejections_have_a_reason/);
    await expect(change("total_minor = NULL")).rejects.toThrow(/submitted_expenses_are_complete/);
  } finally {
    await owner.end();
  }
});
