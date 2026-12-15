-- Safe, backward-compatible enhancements for Bally Jute Mill Gate Management (lorry_weighments)
-- Preserves all historical records and never drops or alters existing columns.

ALTER TABLE IF EXISTS "lorry_weighments"
  ADD COLUMN IF NOT EXISTS "mill_gross_time" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "mill_tare_time" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "electric_gross_time" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "electric_tare_time" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "dept_approved_by" TEXT,
  ADD COLUMN IF NOT EXISTS "dept_approved_time" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "verified_by" TEXT,
  ADD COLUMN IF NOT EXISTS "gate_verified_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "reconciled_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "reconciled_by" TEXT,
  ADD COLUMN IF NOT EXISTS "reconciled_reason" TEXT;

CREATE INDEX IF NOT EXISTS "idx_lorry_weighments_entry_date" ON "lorry_weighments" ("entry_date");
CREATE INDEX IF NOT EXISTS "idx_lorry_weighments_lorry_no" ON "lorry_weighments" ("lorry_no");
CREATE INDEX IF NOT EXISTS "idx_lorry_weighments_status" ON "lorry_weighments" ("status");
CREATE INDEX IF NOT EXISTS "idx_lorry_weighments_gate_pass" ON "lorry_weighments" ("gate_pass");
