import type { Request, RequestHandler } from "express";
import { config } from "../config.js";
import { HttpError } from "../errors.js";
import type { Role } from "../generated/prisma/client.js";
import { findSessionUser, type SessionUser } from "./session.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionUser;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Browsers always say which site sent a change, so requests made by other sites are refused.
export const blockCrossSite: RequestHandler = (req, _res, next) => {
  const { origin } = req.headers;
  if (SAFE_METHODS.has(req.method) || !origin || origin === config.WEB_ORIGIN) return next();
  next(new HttpError(403, "CROSS_SITE", "This request came from another site."));
};

export const requireLogin: RequestHandler = async (req, _res, next) => {
  const user = await findSessionUser(req);
  if (!user) throw new HttpError(401, "NOT_LOGGED_IN", "Log in to continue.");
  req.user = user;
  next();
};

// Temporary passwords are known to an admin, so they only allow choosing a new one.
export const requireOwnPassword: RequestHandler = (req, _res, next) => {
  if (currentUser(req).mustChangePassword) {
    throw new HttpError(403, "PASSWORD_CHANGE_REQUIRED", "Choose your own password first.");
  }
  next();
};

// Demo visitors use prepared receipts, so nobody uploads private files or uses up the AI service.
export const refuseDemo: RequestHandler = (req, _res, next) => {
  if (currentUser(req).demoId) throw new HttpError(403, "NOT_IN_DEMO", "This is not available in the demo.");
  next();
};

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!roles.includes(currentUser(req).role)) {
      throw new HttpError(403, "NOT_ALLOWED", "You do not have access to this.");
    }
    next();
  };

export const currentUser = (req: Request): SessionUser => {
  if (!req.user) throw new Error("requireLogin must run before this route");
  return req.user;
};
