import { Router } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { Category } from "../generated/prisma/client.js";

const params = z.object({ category: z.enum(Category) });
// Null removes the limit. The most PostgreSQL's integer type can hold is 2,147,483,647.
const body = z.object({
  maxTotalMinor: z
    .int()
    .min(1, "Enter an amount above zero.")
    .max(2_147_483_647, "This is too large.")
    .nullable(),
});

export const limitRoutes = Router();

limitRoutes.get("/", async (_req, res) => {
  const saved = new Map((await db.categoryLimit.findMany()).map((row) => [row.category, row.maxTotalMinor]));
  const limits = Object.values(Category).map((category) => ({
    category,
    maxTotalMinor: saved.get(category) ?? null,
  }));
  res.json({ limits });
});

limitRoutes.put("/:category", async (req, res) => {
  const { category } = params.parse(req.params);
  const { maxTotalMinor } = body.parse(req.body);
  if (maxTotalMinor === null) {
    await db.categoryLimit.deleteMany({ where: { category } });
  } else {
    await db.categoryLimit.upsert({
      where: { category },
      create: { category, maxTotalMinor },
      update: { maxTotalMinor },
    });
  }
  res.json({ limit: { category, maxTotalMinor } });
});
