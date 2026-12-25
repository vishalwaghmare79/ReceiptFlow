import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import multer, { MulterError } from "multer";
import { z } from "zod";
import { currentUser } from "../auth/middleware.js";
import { db } from "../db.js";
import { HttpError, idParam, notFound, PAGE_SIZE, pageQuery } from "../errors.js";
import { ExpenseStatus, type Prisma } from "../generated/prisma/client.js";
import { detailColumns, detailsBody, saveDetails, toDetails } from "./details.js";
import { createExpense, deleteExpense, ownExpense } from "./service.js";
import { files } from "./files.js";

const MAX_FILE_MB = 10;

const listQuery = pageQuery.extend({
  status: z.enum(ExpenseStatus).exclude(["DELETED"]).optional(),
});

const select = {
  id: true,
  status: true,
  createdAt: true,
  receipt: { select: { mimeType: true, pageCount: true } },
  ...detailColumns,
} satisfies Prisma.ExpenseSelect;

type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof select }>;
const toExpense = <Row extends ExpenseRow>(row: Row) => ({ ...row, ...toDetails(row) });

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

  router.post("/", limitUploads, receiveFile, async (req, res) => {
    if (!req.file) {
      const message = "Choose a receipt to upload.";
      throw new HttpError(400, "INVALID_RECEIPT", message, { receipt: message });
    }
    const { id } = await createExpense(currentUser(req).id, req.file.buffer);
    const expense = await db.expense.findUniqueOrThrow({ where: { id }, select });
    res.status(201).json({ expense: toExpense(expense) });
  });

  router.get("/", async (req, res) => {
    const { page, status } = listQuery.parse(req.query);
    const where = { employeeId: currentUser(req).id, status: status ?? { not: ExpenseStatus.DELETED } };
    const [expenses, total] = await Promise.all([
      db.expense.findMany({
        where,
        select,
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
    const expense = await db.expense.findFirst({
      where: ownExpense(id, currentUser(req).id),
      select: {
        ...select,
        history: {
          select: { id: true, action: true, createdAt: true, actor: { select: { name: true } } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
        extractions: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!expense) throw notFound("This expense");
    const { extractions, ...rest } = expense;
    res.json({ expense: { ...toExpense(rest), lastReading: extractions[0]?.status ?? null } });
  });

  router.get("/:id/receipt", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const expense = await db.expense.findFirst({
      where: ownExpense(id, currentUser(req).id),
      select: { receipt: true },
    });
    if (!expense?.receipt) throw notFound("This receipt");
    const { fileKey, mimeType } = expense.receipt;
    const data = await files.read(fileKey);
    if (!data) throw notFound("This receipt");
    res.type(mimeType).set("Content-Disposition", "inline").send(data);
  });

  router.patch("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await saveDetails(id, currentUser(req).id, detailsBody.parse(req.body));
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    await deleteExpense(id, currentUser(req).id);
    res.status(204).end();
  });

  return router;
};
