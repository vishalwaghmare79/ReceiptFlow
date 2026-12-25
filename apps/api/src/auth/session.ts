import { createHash, randomBytes } from "node:crypto";
import { parseCookie } from "cookie";
import type { CookieOptions, Request, Response } from "express";
import { config } from "../config.js";
import { db } from "../db.js";

const LIFETIME_MS = 12 * 60 * 60 * 1000;

// The __Host- prefix makes browsers insist on HTTPS and refuse the cookie from any other subdomain.
const COOKIE = config.isProduction ? "__Host-session" : "session";
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "lax",
  path: "/",
};

const hashId = (id: string) => createHash("sha256").update(id).digest("hex");
const readCookie = (req: Request) => parseCookie(req.headers.cookie ?? "")[COOKIE];

export const startSession = async (res: Response, userId: string) => {
  const id = randomBytes(32).toString("base64url");
  const now = new Date();
  await db.session.deleteMany({ where: { userId, expiresAt: { lte: now } } });
  await db.session.create({
    data: { idHash: hashId(id), userId, expiresAt: new Date(now.getTime() + LIFETIME_MS) },
  });
  res.cookie(COOKIE, id, { ...COOKIE_OPTIONS, maxAge: LIFETIME_MS });
};

export const endSession = async (req: Request, res: Response) => {
  const id = readCookie(req);
  if (id) await db.session.deleteMany({ where: { idHash: hashId(id) } });
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
};

// The user is read on every request, so a changed role or a deactivated account takes effect at once.
export const findSessionUser = async (req: Request) => {
  const id = readCookie(req);
  if (!id) return null;
  const session = await db.session.findUnique({
    where: { idHash: hashId(id) },
    include: { user: { omit: { passwordHash: true } } },
  });
  return session && session.expiresAt > new Date() && session.user.active ? session.user : null;
};

export type SessionUser = NonNullable<Awaited<ReturnType<typeof findSessionUser>>>;
