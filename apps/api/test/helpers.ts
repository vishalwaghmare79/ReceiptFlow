import { Client } from "pg";
import request from "supertest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { db } from "../src/db.js";
import type { Role } from "../src/generated/prisma/client.js";

export const PASSWORD = "correct horse battery";
const passwordHash = await hashPassword(PASSWORD);

export const app = () => request.agent(createApp());

// The API's own database user is not allowed to empty tables, so the owner does it.
export const emptyDatabase = async () => {
  const owner = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await owner.connect();
  await owner.query(
    "TRUNCATE users, teams, sessions, category_limits, expenses, receipts, audit_log, outbox, inbox, extractions, failed_jobs CASCADE",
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
