-- CreateEnum
CREATE TYPE "extraction_status" AS ENUM ('OK', 'FAILED');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "category" "category",
ADD COLUMN     "currency" CHAR(3),
ADD COLUMN     "edited_at" TIMESTAMPTZ(3),
ADD COLUMN     "merchant" TEXT,
ADD COLUMN     "purchased_on" DATE,
ADD COLUMN     "tax_minor" BIGINT,
ADD COLUMN     "total_minor" BIGINT;

-- CreateTable
CREATE TABLE "extractions" (
    "id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "status" "extraction_status" NOT NULL,
    "model" TEXT,
    "fields" JSONB,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "duration_ms" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox" (
    "event_id" UUID NOT NULL,
    "handled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "failed_jobs" (
    "id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "event" JSONB NOT NULL,
    "error" TEXT NOT NULL,
    "failed_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "failed_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "extractions_event_id_key" ON "extractions"("event_id");

-- CreateIndex
CREATE INDEX "extractions_expense_id_created_at_idx" ON "extractions"("expense_id", "created_at");

-- CreateIndex
CREATE INDEX "inbox_handled_at_idx" ON "inbox"("handled_at");

-- CreateIndex
CREATE INDEX "failed_jobs_resolved_at_failed_at_idx" ON "failed_jobs"("resolved_at", "failed_at");

-- AddForeignKey
ALTER TABLE "extractions" ADD CONSTRAINT "extractions_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma cannot express
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amounts" CHECK ("total_minor" > 0 AND "tax_minor" >= 0);

-- Rights for the API's database user. What the AI answered can never be changed.
GRANT SELECT, INSERT ON "extractions" TO "receiptflow_app";
GRANT SELECT, INSERT, DELETE ON "inbox" TO "receiptflow_app";
GRANT SELECT, INSERT, UPDATE ON "failed_jobs" TO "receiptflow_app";
