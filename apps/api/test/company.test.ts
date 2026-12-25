import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import type { Category, ExpenseStatus } from "../src/generated/prisma/client.js";
import { addExpenseIn, addUser, emptyDatabase, loginAs } from "./helpers.js";

type Agent = Awaited<ReturnType<typeof loginAs>>;
type User = Awaited<ReturnType<typeof addUser>>;

let kavya: User, ravi: User, arjun: User;
let admin: Agent, manager: Agent;
let engineering: string, sales: string;

interface Extra {
  teamId?: string | null;
  totalMinor?: number;
  currency?: string;
  category?: Category;
  purchasedOn?: Date;
}
const add = async (owner: User, status: ExpenseStatus, extra: Extra = {}) => {
  const { id } = await addExpenseIn(status, owner.id);
  await db.expense.update({ where: { id }, data: { teamId: owner.teamId, ...extra } });
  return id;
};
const list = async (agent: Agent, query = "") => {
  const { body } = await agent.get(`/api/company-expenses${query}`).expect(200);
  const { expenses, total } = body as { expenses: { id: string }[]; total: number };
  expect(total).toBe(expenses.length);
  return expenses.map(({ id }) => id).sort();
};
const totals = async (agent: Agent, query = "") =>
  (await agent.get(`/api/company-expenses/totals${query}`).expect(200)).body.totals as unknown[];

beforeEach(async () => {
  await emptyDatabase();
  arjun = await addUser("MANAGER", "arjun@test.dev");
  const sara = await addUser("MANAGER", "sara@test.dev");
  await addUser("ADMIN", "meera@test.dev");
  engineering = (await db.team.create({ data: { name: "Engineering", managerId: arjun.id } })).id;
  sales = (await db.team.create({ data: { name: "Sales", managerId: sara.id } })).id;
  kavya = await addUser("EMPLOYEE", "kavya@test.dev", { teamId: engineering });
  ravi = await addUser("EMPLOYEE", "ravi@test.dev", { teamId: sales });
  admin = await loginAs("meera@test.dev");
  manager = await loginAs("arjun@test.dev");
});
afterAll(() => db.$disconnect());

test("admins see everything submitted, managers only their team, and employees nothing", async () => {
  const mine = [await add(kavya, "SUBMITTED"), await add(kavya, "APPROVED"), await add(kavya, "REJECTED")];
  const others = [await add(ravi, "APPROVED"), await add(arjun, "SUBMITTED")];
  for (const status of ["PROCESSING", "NEEDS_REVIEW", "DELETED"] as const) await add(kavya, status);

  expect(await list(admin)).toEqual([...mine, ...others].sort());
  expect(await list(manager)).toEqual([...mine].sort());
  // Asking for another team does not open it.
  expect(await list(manager, `?teamId=${sales}`)).toEqual([]);
  expect(await totals(manager, `?teamId=${sales}`)).toEqual([]);
  // The totals follow the same rule as the list.
  expect(await totals(manager)).toMatchObject([{ count: 3 }]);
  expect(await totals(admin)).toMatchObject([{ count: 5 }]);

  const employee = await loginAs("kavya@test.dev");
  await employee.get("/api/company-expenses").expect(403);
  await employee.get("/api/company-expenses/totals").expect(403);
});

test("a manager without a team sees nothing", async () => {
  await add(kavya, "SUBMITTED");
  await add(await addUser("EMPLOYEE", "nina@test.dev"), "SUBMITTED");
  await db.team.updateMany({ data: { managerId: null } });
  expect(await list(manager)).toEqual([]);
  expect(await totals(manager)).toEqual([]);
});

test("filters narrow the list, and work together", async () => {
  const travel = await add(kavya, "APPROVED", { category: "TRAVEL", purchasedOn: new Date("2026-11-30") });
  const first = await add(kavya, "APPROVED", { category: "MEALS", purchasedOn: new Date("2026-12-01") });
  const last = await add(ravi, "SUBMITTED", { category: "MEALS", purchasedOn: new Date("2026-12-31") });

  expect(await list(admin, "?status=SUBMITTED")).toEqual([last]);
  expect(await list(admin, "?category=TRAVEL")).toEqual([travel]);
  expect(await list(admin, `?teamId=${engineering}`)).toEqual([travel, first].sort());
  expect(await list(admin, "?month=2026-12")).toEqual([first, last].sort());
  expect(await list(admin, "?month=2026-11")).toEqual([travel]);
  expect(await list(admin, `?month=2026-12&category=MEALS&teamId=${sales}`)).toEqual([last]);
  for (const bad of [
    "status=PROCESSING",
    "month=2026-13",
    "month=x",
    "teamId=1",
    "category=YACHTS",
    "page=0",
  ]) {
    await admin.get(`/api/company-expenses?${bad}`).expect(400);
  }
});

test("totals are added per group and status, and currencies stay apart", async () => {
  await add(kavya, "APPROVED", {
    category: "MEALS",
    totalMinor: 100_50,
    purchasedOn: new Date("2026-12-05"),
  });
  await add(kavya, "APPROVED", {
    category: "MEALS",
    totalMinor: 200_25,
    purchasedOn: new Date("2026-12-20"),
  });
  await add(ravi, "SUBMITTED", { category: "MEALS", totalMinor: 70_00, purchasedOn: new Date("2026-11-05") });
  await add(ravi, "REJECTED", { category: "MEALS", totalMinor: 5_00, purchasedOn: new Date("2026-11-06") });
  await add(ravi, "APPROVED", { category: "MEALS", totalMinor: 9_00, currency: "USD", teamId: null });

  const byCategory = await totals(admin);
  expect(byCategory).toHaveLength(2);
  expect(byCategory).toEqual(
    expect.arrayContaining([
      {
        key: "MEALS",
        name: null,
        currency: "INR",
        count: 4,
        waitingMinor: 70_00,
        approvedMinor: 300_75,
        rejectedMinor: 5_00,
      },
      expect.objectContaining({ key: "MEALS", currency: "USD", count: 1, approvedMinor: 9_00 }),
    ]),
  );

  const byTeam = await totals(admin, "?groupBy=team");
  expect(byTeam).toHaveLength(3);
  expect(byTeam).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: engineering, name: "Engineering", approvedMinor: 300_75 }),
      expect.objectContaining({ key: sales, name: "Sales", waitingMinor: 70_00, rejectedMinor: 5_00 }),
      expect.objectContaining({ key: null, name: null, currency: "USD" }),
    ]),
  );

  const byMonth = await totals(admin, "?groupBy=month&status=APPROVED&category=MEALS&month=2026-12");
  expect(byMonth).toContainEqual(
    expect.objectContaining({ key: "2026-12", currency: "INR", approvedMinor: 300_75 }),
  );
  await admin.get("/api/company-expenses/totals?groupBy=person").expect(400);
});

test("long lists come in pages, newest first", async () => {
  for (let i = 0; i < 21; i++) await addExpenseIn("SUBMITTED", kavya.id, new Date(Date.UTC(2026, 0, 1 + i)));
  const first = (await admin.get("/api/company-expenses").expect(200)).body;
  const second = (await admin.get("/api/company-expenses?page=2").expect(200)).body;
  expect([first.expenses.length, second.expenses.length, first.total, first.totalPages]).toEqual([
    20, 1, 21, 2,
  ]);
  expect(first.expenses[0].submittedAt).toBe("2026-01-21T00:00:00.000Z");
});
