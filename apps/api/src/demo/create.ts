// Every visitor gets their own copy of the sample company, so nobody sees or spoils anyone else's.
import { createHash, randomUUID } from "node:crypto";
import {
  RECEIPT_EXTRACTED,
  RECEIPT_UPLOADED,
  type ReceiptExtracted,
  type ReceiptUploaded,
} from "@receiptflow/events";
import { db } from "../db.js";
import { HttpError } from "../errors.js";
import { files } from "../expenses/files.js";
import { dateDaysAgo, type Warning } from "../expenses/warnings.js";
import { ExpenseStatus, Role, type Prisma } from "../generated/prisma/client.js";
import { wakeOutbox } from "../messaging/outbox.js";
import { DEMO_LIMITS, PREPARED } from "./limits.js";
import { DEMO_MIME_TYPE, demoFileKey, detailsOf, preparedFields, type ShopName } from "./receipts.js";

const MOST_AT_ONCE = 300;
const MOST_EXPENSES = 40;
const HOUR_MS = 60 * 60 * 1000;

type Person = "kavya" | "rohan" | "neha";
interface Sample {
  shop: ShopName;
  by: Person;
  daysAgo: number;
  status: "NEEDS_REVIEW" | "SUBMITTED" | "APPROVED" | "REJECTED";
  reason?: string;
  warnings?: Warning[];
}

const overLimit = (category: "MEALS" | "LODGING"): Warning[] => [
  { code: "OVER_LIMIT", limitMinor: DEMO_LIMITS[category] ?? 0 },
];

const SAMPLES: Sample[] = [
  { shop: "train", by: "kavya", daysAgo: 1, status: "NEEDS_REVIEW" },
  { shop: "lunch", by: "kavya", daysAgo: 3, status: "SUBMITTED" },
  { shop: "dinner", by: "rohan", daysAgo: 2, status: "SUBMITTED", warnings: overLimit("MEALS") },
  { shop: "suite", by: "neha", daysAgo: 4, status: "SUBMITTED", warnings: overLimit("LODGING") },
  { shop: "courier", by: "neha", daysAgo: 5, status: "SUBMITTED" },
  { shop: "software", by: "rohan", daysAgo: 8, status: "APPROVED" },
  {
    shop: "gifts",
    by: "kavya",
    daysAgo: 9,
    status: "REJECTED",
    reason: "Gifts for family are not a work expense.",
  },
  { shop: "stationery", by: "neha", daysAgo: 12, status: "APPROVED" },
  { shop: "hotel", by: "kavya", daysAgo: 16, status: "APPROVED" },
  { shop: "lunch", by: "rohan", daysAgo: 21, status: "APPROVED" },
  { shop: "train", by: "neha", daysAgo: 27, status: "APPROVED" },
  { shop: "software", by: "rohan", daysAgo: 38, status: "APPROVED" },
  { shop: "courier", by: "kavya", daysAgo: 41, status: "APPROVED" },
  {
    shop: "dinner",
    by: "neha",
    daysAgo: 46,
    status: "REJECTED",
    reason: "Please split personal guests from the bill.",
    warnings: overLimit("MEALS"),
  },
  { shop: "stationery", by: "rohan", daysAgo: 55, status: "APPROVED" },
  { shop: "hotel", by: "neha", daysAgo: 63, status: "APPROVED" },
  { shop: "software", by: "rohan", daysAgo: 68, status: "APPROVED" },
  { shop: "train", by: "kavya", daysAgo: 74, status: "APPROVED" },
];

const hashOf = (shop: ShopName, date: string) =>
  createHash("sha256").update(`demo ${shop} ${date}`).digest("hex");

const PEOPLE = { manager: "Arjun Nair", kavya: "Kavya Rao", rohan: "Rohan Shah", neha: "Neha Iyer" };
type Name = keyof typeof PEOPLE;
/** The address cannot exist, and nobody can log in with it. */
const demoEmail = (name: Name, demoId: string) => `${name}.${demoId}@demo.invalid`;

export const findDemoUser = (demoId: string, role: Role) =>
  db.user.findUnique({
    where: { email: demoEmail(role === Role.MANAGER ? "manager" : "kavya", demoId) },
    omit: { passwordHash: true },
  });

export const createDemo = async () => {
  if ((await db.demo.count()) >= MOST_AT_ONCE) {
    throw new HttpError(
      503,
      "DEMO_BUSY",
      "Many people are trying the demo right now. Please come back later.",
    );
  }
  const demoId = randomUUID();
  const teamId = randomUUID();
  const ids = Object.fromEntries(Object.keys(PEOPLE).map((name) => [name, randomUUID()])) as Record<
    Name,
    string
  >;

  const expenses: Prisma.ExpenseCreateManyInput[] = [];
  const receipts: Prisma.ReceiptCreateManyInput[] = [];
  const history: Prisma.AuditEntryCreateManyInput[] = [];
  for (const [index, { shop, by, daysAgo, status, reason, warnings = [] }] of SAMPLES.entries()) {
    const id = randomUUID();
    const date = dateDaysAgo(daysAgo);
    // Spread over the day, because real people do not all upload at the same minute.
    const uploaded = Date.now() - daysAgo * 24 * HOUR_MS + (1 + ((index * 3.7) % 9)) * HOUR_MS;
    const at = (minutes: number) => new Date(uploaded + minutes * 60_000);
    const sent = status !== ExpenseStatus.NEEDS_REVIEW;
    const decided = status === ExpenseStatus.APPROVED || status === ExpenseStatus.REJECTED;
    expenses.push({
      id,
      employeeId: ids[by],
      status,
      createdAt: at(0),
      ...detailsOf(shop, date),
      warnings,
      ...(sent && { submittedAt: at(3), teamId }),
      ...(decided && { decidedAt: at(300), decidedById: ids.manager }),
      rejectReason: reason,
    });
    receipts.push({
      expenseId: id,
      fileKey: demoFileKey(shop, date, id),
      fileHash: hashOf(shop, date),
      mimeType: DEMO_MIME_TYPE,
      pageCount: 1,
    });
    const add = (action: string, minutes: number, actorId?: string) =>
      history.push({ expenseId: id, action, createdAt: at(minutes), actorId });
    add("UPLOADED", 0, ids[by]);
    add("READ", 1);
    if (sent) add("SUBMITTED", 3, ids[by]);
    if (decided) add(status, 300, ids.manager);
  }

  await db.$transaction([
    db.demo.create({ data: { id: demoId } }),
    db.user.createMany({
      data: (Object.keys(PEOPLE) as Name[]).map((name) => ({
        id: ids[name],
        demoId,
        name: PEOPLE[name],
        email: demoEmail(name, demoId),
        role: name === "manager" ? Role.MANAGER : Role.EMPLOYEE,
        // Not a hash, so no password can ever match it.
        passwordHash: "none",
        mustChangePassword: false,
      })),
    }),
    db.team.create({ data: { id: teamId, demoId, name: "Engineering", managerId: ids.manager } }),
    db.user.updateMany({ where: { demoId, role: Role.EMPLOYEE }, data: { teamId } }),
    db.expense.createMany({ data: expenses }),
    db.receipt.createMany({ data: receipts }),
    db.auditEntry.createMany({ data: history }),
  ]);
  return demoId;
};

/** Receipts a visitor can add. The dinner is one a colleague already submitted, so it earns two warnings. */
export const TO_ADD: { shop: ShopName; daysAgo: number; about: string }[] = [
  { shop: "stationery", daysAgo: 1, about: "A clear receipt" },
  { shop: "taxi", daysAgo: 2, about: "The date is smudged" },
  { shop: "dinner", daysAgo: 2, about: "Expensive, and already claimed" },
];

/**
 * Takes the same way through Kafka and the AI worker as a real receipt. The worker finds a result that is
 * already saved and passes it on, so no AI service is called.
 */
export const addSampleReceipt = async (employeeId: string, { shop, daysAgo }: (typeof TO_ADD)[number]) => {
  if ((await db.expense.count({ where: { employeeId } })) >= MOST_EXPENSES) {
    throw new HttpError(409, "DEMO_FULL", "This demo is full. Log out and start a new one.");
  }
  const id = randomUUID();
  const eventId = randomUUID();
  const date = dateDaysAgo(daysAgo);
  const fileKey = demoFileKey(shop, date, id);
  const occurredAt = new Date().toISOString();
  const result: ReceiptExtracted = {
    eventId,
    type: RECEIPT_EXTRACTED,
    occurredAt,
    expenseId: id,
    data: {
      status: "ok",
      model: PREPARED,
      fields: preparedFields(shop, date),
      inputTokens: null,
      outputTokens: null,
      durationMs: 0,
    },
  };
  const event: ReceiptUploaded = {
    eventId,
    type: RECEIPT_UPLOADED,
    occurredAt,
    expenseId: id,
    data: { fileKey, mimeType: DEMO_MIME_TYPE, pageCount: 1 },
  };
  await files.replace(`results/${eventId}.json`, Buffer.from(JSON.stringify(result)));
  await db.$transaction([
    db.expense.create({
      data: {
        id,
        employeeId,
        receipt: {
          create: { fileKey, fileHash: hashOf(shop, date), mimeType: DEMO_MIME_TYPE, pageCount: 1 },
        },
        history: { create: { actorId: employeeId, action: "UPLOADED" } },
      },
    }),
    db.outboxEvent.create({ data: { eventId, topic: event.type, key: id, payload: event } }),
  ]);
  wakeOutbox();
  return id;
};
