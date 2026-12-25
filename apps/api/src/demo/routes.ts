import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { currentUser, requireLogin } from "../auth/middleware.js";
import { publicUser } from "../auth/routes.js";
import { endSession, startSession, type SessionUser } from "../auth/session.js";
import { config } from "../config.js";
import { HttpError, notFound } from "../errors.js";
import { dateDaysAgo } from "../expenses/warnings.js";
import { Role } from "../generated/prisma/client.js";
import { addSampleReceipt, createDemo, findDemoUser, TO_ADD } from "./create.js";
import { DEMO_MIME_TYPE, drawReceipt, SHOPS } from "./receipts.js";

const startBody = z.object({ role: z.enum(["EMPLOYEE", "MANAGER"]) });

const limit = (windowMinutes: number, most: number, keyOf: "address" | "user") =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: most,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => (keyOf === "user" ? currentUser(req).id : ipKeyGenerator(req.ip ?? "")),
    handler: (_req, _res, next) =>
      next(new HttpError(429, "TOO_MANY_REQUESTS", "That is a lot at once. Please try again in a while.")),
  });

const demoOf = (user: SessionUser) => {
  if (!user.demoId) throw notFound("This address");
  return user.demoId;
};
const findSample = (shop: unknown) => {
  const sample = TO_ADD.find((item) => item.shop === shop);
  if (!sample) throw notFound("This receipt");
  return sample;
};

export const demoRoutes = () => {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ enabled: config.DEMO });
  });
  router.use((_req, _res, next) => next(config.DEMO ? undefined : notFound("This address")));

  router.post("/", limit(60, 20, "address"), async (req, res) => {
    const { role } = startBody.parse(req.body);
    const user = await findDemoUser(await createDemo(), role);
    if (!user) throw new Error("The demo was created without its people");
    await endSession(req, res);
    await startSession(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  // Lets a visitor submit something as the employee and then decide on it as the manager.
  router.post("/switch", requireLogin, async (req, res) => {
    const current = currentUser(req);
    const other = current.role === Role.MANAGER ? Role.EMPLOYEE : Role.MANAGER;
    const user = await findDemoUser(demoOf(current), other);
    if (!user) throw notFound("This demo");
    await endSession(req, res);
    await startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  router.get("/receipts", requireLogin, (req, res) => {
    demoOf(currentUser(req));
    res.json({
      receipts: TO_ADD.map(({ shop, about }) => ({ shop, about, merchant: SHOPS[shop].merchant })),
    });
  });

  router.get("/receipts/:shop", requireLogin, (req, res) => {
    demoOf(currentUser(req));
    const { shop, daysAgo } = findSample(req.params.shop);
    res.type(DEMO_MIME_TYPE).send(drawReceipt(shop, dateDaysAgo(daysAgo)));
  });

  router.post("/receipts/:shop", requireLogin, limit(10, 30, "user"), async (req, res) => {
    const user = currentUser(req);
    demoOf(user);
    res.status(201).json({ expense: { id: await addSampleReceipt(user.id, findSample(req.params.shop)) } });
  });

  return router;
};
