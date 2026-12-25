import type { ErrorRequestHandler, RequestHandler } from "express";
import { z, ZodError } from "zod";
import { Prisma } from "./generated/prisma/client.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, "NOT_FOUND", `${what} was not found.`);
export const conflict = (message: string, field?: string) =>
  new HttpError(409, "CONFLICT", message, field ? { [field]: message } : undefined);

export const unknownRoute: RequestHandler = (_req, _res, next) => next(notFound("This address"));

const fromZod = (error: ZodError) => {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[issue.path.join(".") || "body"] ??= issue.message;
  return new HttpError(400, "INVALID_INPUT", "Check the highlighted fields.", fields);
};

const toHttpError = (error: unknown): HttpError | null => {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) return fromZod(error);
  // Another request changed the same data first.
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return conflict("That name or email is already in use.");
    if (error.code === "P2003") return conflict("That person or team no longer exists.");
    if (error.code === "P2025") return notFound("That record");
  }
  // Errors from Express itself, such as broken JSON or a body that is too large.
  const status = (error as { status?: unknown })?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new HttpError(status, "BAD_REQUEST", "The request could not be read.");
  }
  return null;
};

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const known = toHttpError(error);
  if (!known) req.log.error({ err: error }, "Unexpected error");
  const { status, code, message, fields } =
    known ?? new HttpError(500, "SERVER_ERROR", "Something went wrong. Please try again.");
  res.status(status).json({ error: { code, message, fields } });
};

export const PAGE_SIZE = 20;
export const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });

export const idParam = z.object({ id: z.uuid() });
