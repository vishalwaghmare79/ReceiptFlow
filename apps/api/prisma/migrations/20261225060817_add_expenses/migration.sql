-- CreateEnum
CREATE TYPE "expense_status" AS ENUM ('PROCESSING', 'NEEDS_REVIEW', 'SUBMITTED', 'APPROVED', 'REJECTED', 'DELETED');

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "status" "expense_status" NOT NULL DEFAULT 'PROCESSING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "page_count" INTEGER NOT NULL,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" BIGSERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_employee_id_created_at_idx" ON "expenses"("employee_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "expenses_status_created_at_idx" ON "expenses"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_expense_id_key" ON "receipts"("expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_file_key_key" ON "receipts"("file_key");

-- CreateIndex
CREATE INDEX "receipts_file_hash_idx" ON "receipts"("file_hash");

-- CreateIndex
CREATE INDEX "audit_log_expense_id_created_at_idx" ON "audit_log"("expense_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_key" ON "outbox"("event_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at_id_idx" ON "outbox"("sent_at", "id");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rights for the API's database user. The history can only be added to.
GRANT SELECT, INSERT, UPDATE ON "expenses" TO "receiptflow_app";
GRANT SELECT, INSERT ON "receipts", "audit_log" TO "receiptflow_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON "outbox" TO "receiptflow_app";
GRANT USAGE ON SEQUENCE "outbox_id_seq" TO "receiptflow_app";
