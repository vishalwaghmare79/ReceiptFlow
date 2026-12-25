// Sample people for local use. Safe to run again: existing accounts are left as they are.
import "./env.js";
import { Role } from "./generated/prisma/enums.js";

const { config } = await import("./config.js");
const { db } = await import("./db.js");
const { hashPassword, newPassword } = await import("./auth/password.js");

if (config.isProduction) throw new Error("Sample accounts must not be created in production.");
const passwordHash = await hashPassword(newPassword.parse(process.env.SEED_PASSWORD));

const addPerson = (name: string, email: string, role: Role, teamId?: string) =>
  db.user.upsert({
    where: { email },
    update: {},
    create: { name, email, role, teamId, passwordHash, mustChangePassword: false },
  });

await addPerson("Meera Joshi", "admin@example.com", Role.ADMIN);
const manager = await addPerson("Arjun Nair", "manager@example.com", Role.MANAGER);
const name = "Engineering";
const team =
  (await db.team.findFirst({ where: { name, demoId: null } })) ??
  (await db.team.create({ data: { name, managerId: manager.id } }));
await addPerson("Kavya Rao", "employee@example.com", Role.EMPLOYEE, team.id);

await db.categoryLimit.createMany({
  data: [
    { category: "MEALS", maxTotalMinor: 150_000 },
    { category: "LODGING", maxTotalMinor: 800_000 },
  ],
  skipDuplicates: true,
});

console.log("Sample accounts: admin@example.com, manager@example.com, employee@example.com");
console.log("Their password is SEED_PASSWORD in .env.");
await db.$disconnect();
