import { randomUUID } from "node:crypto";
import { receiptUploaded } from "@receiptflow/events";
import { Router } from "express";
import { currentUser } from "../auth/middleware.js";
import { db } from "../db.js";
import { conflict, idParam, notFound, PAGE_SIZE, pageQuery } from "../errors.js";
import { ExpenseStatus, type Prisma } from "../generated/prisma/client.js";
import { wakeOutbox } from "../messaging/outbox.js";

export const failedJobRoutes = Router();

failedJobRoutes.get("/", async (req, res) => {
  const { page } = pageQuery.parse(req.query);
  const where = { resolvedAt: null };
  const [jobs, total] = await Promise.all([
    db.failedJob.findMany({
      where,
      // The event itself is left out, because an admin should not see an employee's unfinished receipt.
      select: { id: true, topic: true, error: true, failedAt: true },
      orderBy: [{ failedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.failedJob.count({ where }),
  ]);
  res.json({ jobs, page, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
});

// Only one admin can deal with a job, even if two press the button together.
const takeJob = async (tx: Prisma.TransactionClient, id: string) => {
  const { count } = await tx.failedJob.updateMany({
    where: { id, resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
  if (count === 0) throw notFound("This failed job");
  return tx.failedJob.findUniqueOrThrow({ where: { id } });
};

failedJobRoutes.post("/:id/retry", async (req, res) => {
  const { id } = idParam.parse(req.params);
  await db.$transaction(async (tx) => {
    const job = await takeJob(tx, id);
    const parsed = receiptUploaded.safeParse(job.event);
    if (!parsed.success) throw conflict("This job is damaged and cannot be tried again. Remove it instead.");
    const { expenseId } = parsed.data;
    const expense = await tx.expense.findUnique({ where: { id: expenseId } });
    if (!expense || expense.status === ExpenseStatus.DELETED) {
      throw conflict("The employee has deleted this expense. Remove the job instead.");
    }

    // A new ID, because the worker ignores one it has already handled.
    const event = { ...parsed.data, eventId: randomUUID(), occurredAt: new Date().toISOString() };
    await tx.outboxEvent.create({
      data: { eventId: event.eventId, topic: event.type, key: expenseId, payload: event },
    });
    await tx.auditEntry.create({
      data: { expenseId, actorId: currentUser(req).id, action: "READING_RETRIED" },
    });
  });
  wakeOutbox();
  res.status(204).end();
});

failedJobRoutes.delete("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  await db.$transaction((tx) => takeJob(tx, id));
  res.status(204).end();
});
