import { Client } from "pg";
import request from "supertest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { db } from "../src/db.js";
import type { ExpenseStatus, Role } from "../src/generated/prisma/client.js";

export const PASSWORD = "correct horse battery";
const passwordHash = await hashPassword(PASSWORD);

export const app = () => request.agent(createApp());

// The API's own database user is not allowed to empty tables, so the owner does it.
export const emptyDatabase = async () => {
  const owner = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await owner.connect();
  await owner.query(
    "TRUNCATE demos, users, teams, sessions, category_limits, expenses, receipts, audit_log, outbox, inbox, extractions, failed_jobs CASCADE",
  );
  await owner.end();
};

export const addUser = (role: Role, email = `${role.toLowerCase()}@test.dev`, extra = {}) =>
  db.user.create({
    data: { name: `Test ${role}`, email, role, passwordHash, mustChangePassword: false, ...extra },
  });

export const loginAs = async (email: string, password = PASSWORD) => {
  const agent = app();
  await agent.post("/api/auth/login").send({ email, password }).expect(200);
  return agent;
};

/** An expense in any status, with everything the database requires for it. */
export const addExpenseIn = async (status: ExpenseStatus, employeeId: string, createdAt = new Date()) => {
  const decided = status === "APPROVED" || status === "REJECTED";
  const decider = { email: "decider@test.dev", name: "Decider", passwordHash, role: "ADMIN" } as const;
  return db.expense.create({
    data: {
      employee: { connect: { id: employeeId } },
      status,
      createdAt,
      ...((decided || status === "SUBMITTED") && {
        submittedAt: createdAt,
        merchant: "Already sent",
        purchasedOn: new Date("2026-12-01"),
        currency: "INR",
        totalMinor: 100,
        category: "OTHER" as const,
      }),
      ...(decided && {
        decidedAt: createdAt,
        decidedBy: { connectOrCreate: { where: { email: decider.email }, create: decider } },
      }),
      ...(status === "REJECTED" && { rejectReason: "Test" }),
    },
  });
};
