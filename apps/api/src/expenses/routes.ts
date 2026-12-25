import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import multer, { MulterError } from "multer";
import { z } from "zod";
import { currentUser, refuseDemo } from "../auth/middleware.js";
import { db } from "../db.js";
import { HttpError, idParam, notFound, PAGE_SIZE, pageQuery } from "../errors.js";
import { ExpenseStatus, type Prisma } from "../generated/prisma/client.js";
import { drawFromKey } from "../demo/receipts.js";
import { visibleTo } from "./access.js";
import { approve, canDecide, deciderColumns, managerOf, reject, submit } from "./approvals.js";
import { detailsBody, saveDetails } from "./details.js";
import { createExpense, deleteExpense, expenseColumns, toExpense } from "./service.js";
import { files } from "./files.js";
import { withVisibleLinks } from "./warnings.js";

const MAX_FILE_MB = 10;

const rejectBody = z.object({
  reason: z.string().trim().min(1, "Give a reason.").max(500, "Use at most 500 characters."),
});

const listQuery = pageQuery.extend({
  status: z.enum(ExpenseStatus).exclude(["DELETED"]).optional(),
});

const person = { select: { name: true } } as const;

const fullColumns = {
  ...expenseColumns,
  ...deciderColumns,
  submittedAt: true,
  decidedAt: true,
  decidedBy: person,
  rejectReason: true,
  warnings: true,
  history: {
    select: { id: true, action: true, createdAt: true, actor: person, before: true, after: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  extractions: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
} satisfies Prisma.ExpenseSelect;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1, fields: 0 },
}).single("receipt");

const receiveFile: RequestHandler = (req, res, next) =>
  upload(req, res, (error: unknown) => {
    if (!(error instanceof MulterError)) return next(error);
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? `This file is larger than ${MAX_FILE_MB} MB.`
        : "Send one file, named receipt.";
    next(new HttpError(400, "INVALID_RECEIPT", message, { receipt: message }));
  });

export const expenseRoutes = () => {
  const router = Router();

  const limitUploads = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => currentUser(req).id,
    handler: (_req, _res, next) =>
      next(
        new HttpError(429, "TOO_MANY_UPLOADS", "That is a lot of receipts at once. Try again in 10 minutes."),
      ),
  });

  router.post("/", refuseDemo, limitUploads, receiveFile, async (req, res) => {
    if (!req.file) {
      const message = "Choose a receipt to upload.";
      throw new HttpError(400, "INVALID_RECEIPT", message, { receipt: message });
    }
    const { id } = await createExpense(currentUser(req).id, req.file.buffer);
    const expense = await db.expense.findUniqueOrThrow({ where: { id }, select: expenseColumns });
    res.status(201).json({ expense: toExpense(expense) });
  });

  router.get("/", async (req, res) => {
    const { page, status } = listQuery.parse(req.query);
    const where = { employeeId: currentUser(req).id, status: status ?? { not: ExpenseStatus.DELETED } };
    const [expenses, total] = await Promise.all([
      db.expense.findMany({
        where,
        select: expenseColumns,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      db.expense.count({ where }),
    ]);
    res.json({
      expenses: expenses.map(toExpense),
      page,
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    });
  });

  router.get("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const user = currentUser(req);
    const expense = await db.expense.findFirst({ where: { id, ...visibleTo(user) }, select: fullColumns });
    if (!expense) throw notFound("This expense");

    const { extractions, history, warnings, employee, employeeId, team, ...rest } = expense;
    res.json({
      expense: {
        ...toExpense(rest),
        lastReading: extractions[0]?.status ?? null,
        // Only corrections show what changed. The other entries speak for themselves.
        history: history.map(({ before, after, ...entry }) =>
          entry.action === "EDITED" ? { ...entry, before, after } : entry,
        ),
        warnings: await withVisibleLinks(warnings, user),
        employee: { name: employee.name },
        isOwn: employeeId === user.id,
        canDecide: canDecide(user, expense),
        // Null means that an admin decides.
        manager: managerOf({ employeeId, employee, team })?.name ?? null,
      },
    });
  });

  router.get("/:id/receipt", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const expense = await db.expense.findFirst({
      where: { id, ...visibleTo(currentUser(req)) },
      select: { receipt: true },
    });
    if (!expense?.receipt) throw notFound("This receipt");
    const { fileKey, mimeType } = expense.receipt;
    const data = drawFromKey(fileKey) ?? (await files.read(fileKey));
    if (!data) throw notFound("This receipt");
    res.type(mimeType).set("Content-Disposition", "inline").send(data);
  });

  router.patch("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await saveDetails(id, currentUser(req).id, detailsBody.parse(req.body));
    res.status(204).end();
  });

  router.post("/:id/submit", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await submit(id, currentUser(req));
    res.status(204).end();
  });

  router.post("/:id/approve", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await approve(id, currentUser(req));
    res.status(204).end();
  });

  router.post("/:id/reject", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await reject(id, currentUser(req), rejectBody.parse(req.body).reason);
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await deleteExpense(id, currentUser(req).id);
    res.status(204).end();
  });

  return router;
};
