import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { db } from "../db.js";
import { HttpError } from "../errors.js";
import { currentUser, refuseDemo, requireLogin } from "./middleware.js";
import { checkPassword, hashPassword, newPassword } from "./password.js";
import { endSession, startSession, type SessionUser } from "./session.js";

export const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

const loginBody = z.object({ email, password: z.string().min(1, "Enter your password.").max(128) });
const passwordBody = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(128),
  newPassword,
});

export const publicUser = ({ id, name, email, role, teamId, mustChangePassword, demoId }: SessionUser) => ({
  id,
  name,
  email,
  role,
  teamId,
  mustChangePassword,
  isDemo: demoId !== null,
});

const limitFailures = (limit: number, perAccount: boolean) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => {
      const address = ipKeyGenerator(req.ip ?? "");
      if (!perAccount) return address;
      return `${address} ${String(req.body?.email ?? "")
        .trim()
        .toLowerCase()
        .slice(0, 254)}`;
    },
    handler: (_req, _res, next) =>
      next(new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Try again in 15 minutes.")),
  });

export const authRoutes = () => {
  const router = Router();

  router.post("/login", limitFailures(50, false), limitFailures(10, true), async (req, res) => {
    const body = loginBody.parse(req.body);
    const user = await db.user.findUnique({ where: { email: body.email, demoId: null } });
    const matches = await checkPassword(user?.passwordHash, body.password);
    // One message for every case, so it does not reveal which accounts exist.
    if (!user || !matches || !user.active) {
      throw new HttpError(401, "WRONG_LOGIN", "The email or password is wrong.");
    }
    await endSession(req, res);
    await startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  router.post("/logout", async (req, res) => {
    await endSession(req, res);
    res.status(204).end();
  });

  router.get("/me", requireLogin, (req, res) => {
    res.json({ user: publicUser(currentUser(req)) });
  });

  router.post("/password", requireLogin, refuseDemo, limitFailures(10, false), async (req, res) => {
    const body = passwordBody.parse(req.body);
    const { id } = currentUser(req);
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id } });
    if (!(await checkPassword(passwordHash, body.currentPassword))) {
      const message = "Your current password is wrong.";
      throw new HttpError(400, "WRONG_PASSWORD", message, { currentPassword: message });
    }
    if (body.newPassword === body.currentPassword) {
      const message = "Choose a different password.";
      throw new HttpError(400, "SAME_PASSWORD", message, { newPassword: message });
    }

    const updated = await hashPassword(body.newPassword);
    // Every session ends, so anyone else who was logged in is out. This browser gets a new one.
    await db.$transaction([
      db.user.update({ where: { id }, data: { passwordHash: updated, mustChangePassword: false } }),
      db.session.deleteMany({ where: { userId: id } }),
    ]);
    await startSession(res, id);
    res.status(204).end();
  });

  return router;
};
