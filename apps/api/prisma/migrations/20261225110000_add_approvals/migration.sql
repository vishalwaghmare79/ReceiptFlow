-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "decided_at" TIMESTAMPTZ(3),
ADD COLUMN     "decided_by" UUID,
ADD COLUMN     "reject_reason" TEXT,
ADD COLUMN     "submitted_at" TIMESTAMPTZ(3),
ADD COLUMN     "team_id" UUID,
ADD COLUMN     "warnings" JSONB NOT NULL DEFAULT '[]';

-- CreateIndex
CREATE INDEX "expenses_team_id_idx" ON "expenses"("team_id");

-- CreateIndex
CREATE INDEX "expenses_purchased_on_total_minor_idx" ON "expenses"("purchased_on", "total_minor");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The most important rules hold even if the code has a mistake.
ALTER TABLE "expenses"
  ADD CONSTRAINT "submitted_expenses_are_complete" CHECK (
    "status" NOT IN ('SUBMITTED', 'APPROVED', 'REJECTED')
    OR num_nulls("submitted_at", "merchant", "purchased_on", "currency", "total_minor", "category") = 0
  ),
  ADD CONSTRAINT "decisions_have_a_decider" CHECK (
    ("status" IN ('APPROVED', 'REJECTED')) = ("decided_by" IS NOT NULL)
    AND ("decided_by" IS NULL) = ("decided_at" IS NULL)
  ),
  ADD CONSTRAINT "nobody_decides_on_their_own" CHECK ("decided_by" <> "employee_id"),
  ADD CONSTRAINT "rejections_have_a_reason" CHECK (("status" = 'REJECTED') = ("reject_reason" IS NOT NULL));
