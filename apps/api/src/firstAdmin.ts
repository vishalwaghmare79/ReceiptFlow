// Creates the first admin on a new server, from its settings. Until that admin logs in and chooses their
// own password, the settings can still correct a mistyped or forgotten one. After that they do nothing.
import "./env.js";
import { checkPassword, hashPassword, newPassword } from "./auth/password.js";
import { email } from "./auth/routes.js";
import { db } from "./db.js";
import { Role } from "./generated/prisma/enums.js";

export const firstAdmin = async (settings: { email?: string; password?: string }) => {
  const login = { email: email.parse(settings.email), password: newPassword.parse(settings.password) };
  const [first, second] = await db.user.findMany({ where: { demoId: null }, take: 2 });
  if (first && (second || first.role !== Role.ADMIN || !first.mustChangePassword)) return "unchanged";
  if (first?.email === login.email && (await checkPassword(first.passwordHash, login.password))) {
    return "unchanged";
  }

  const passwordHash = await hashPassword(login.password);
  if (first) {
    await db.$transaction([
      db.user.update({ where: { id: first.id }, data: { email: login.email, passwordHash } }),
      db.session.deleteMany({ where: { userId: first.id } }),
    ]);
    return "corrected";
  }
  await db.user.create({
    // The password was typed into a hosting setting, so it must be replaced.
    data: { name: "Admin", email: login.email, passwordHash, role: Role.ADMIN, mustChangePassword: true },
  });
  return "created";
};

if (import.meta.main) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  console.log(`First admin: ${await firstAdmin({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })}`);
  await db.$disconnect();
}
