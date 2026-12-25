// Creates the first admin on a new server. It does nothing once anyone exists, so the settings can stay.
import "./env.js";
import { Role } from "./generated/prisma/enums.js";

const { db } = await import("./db.js");
const { hashPassword, newPassword } = await import("./auth/password.js");
const { email } = await import("./auth/routes.js");

if ((await db.user.count()) === 0) {
  await db.user.create({
    data: {
      name: "Admin",
      email: email.parse(process.env.ADMIN_EMAIL),
      passwordHash: await hashPassword(newPassword.parse(process.env.ADMIN_PASSWORD)),
      role: Role.ADMIN,
      // The first password was typed into a hosting command, so it must be replaced.
      mustChangePassword: true,
    },
  });
  console.log("Created the first admin");
}
await db.$disconnect();
