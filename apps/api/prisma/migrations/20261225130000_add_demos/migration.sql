-- CreateTable
CREATE TABLE "demos" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demos_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "demo_id" UUID;
ALTER TABLE "teams" ADD COLUMN     "demo_id" UUID;

-- DropIndex
DROP INDEX "teams_name_key";

-- CreateIndex
CREATE INDEX "demos_created_at_idx" ON "demos"("created_at");
CREATE INDEX "users_demo_id_idx" ON "users"("demo_id");
-- Real teams have no demo, and their names must still be different from each other.
CREATE UNIQUE INDEX "teams_demo_id_name_key" ON "teams"("demo_id", "name") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_demo_id_fkey" FOREIGN KEY ("demo_id") REFERENCES "demos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "teams" ADD CONSTRAINT "teams_demo_id_fkey" FOREIGN KEY ("demo_id") REFERENCES "demos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "users" ADD CONSTRAINT "demos_have_no_admin" CHECK ("demo_id" IS NULL OR "role" <> 'ADMIN');

GRANT SELECT, INSERT ON "demos" TO "receiptflow_app";

-- The API's database user cannot delete history. This function can, but only for demos older than a day.
CREATE FUNCTION remove_old_demos() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  old uuid[] := ARRAY(SELECT id FROM demos WHERE created_at < now() - interval '1 day');
  people uuid[] := ARRAY(SELECT id FROM users WHERE demo_id = ANY(old));
  gone uuid[] := ARRAY(SELECT id FROM expenses WHERE employee_id = ANY(people));
BEGIN
  DELETE FROM audit_log WHERE expense_id = ANY(gone);
  DELETE FROM extractions WHERE expense_id = ANY(gone);
  DELETE FROM receipts WHERE expense_id = ANY(gone);
  DELETE FROM outbox WHERE key = ANY(gone::text[]);
  DELETE FROM expenses WHERE id = ANY(gone);
  UPDATE users SET team_id = NULL WHERE id = ANY(people);
  DELETE FROM teams WHERE demo_id = ANY(old);
  DELETE FROM users WHERE id = ANY(people);
  DELETE FROM demos WHERE id = ANY(old);
END $$;
REVOKE EXECUTE ON FUNCTION remove_old_demos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION remove_old_demos() TO "receiptflow_app";
