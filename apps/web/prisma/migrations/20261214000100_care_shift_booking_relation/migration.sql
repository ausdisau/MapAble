-- Repair an inherited migration-history omission. The existing Prisma schema
-- already declares this optional relation; private Care request reads include
-- shifts and therefore select the column even when there are no shift rows.
-- Canonical schema baselines may already contain it, so add only missing pieces.
ALTER TABLE "CareShift" ADD COLUMN IF NOT EXISTS "careBookingId" TEXT;

CREATE INDEX IF NOT EXISTS "CareShift_careBookingId_idx"
  ON "CareShift"("careBookingId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = '"CareShift"'::regclass
      AND conname = 'CareShift_careBookingId_fkey'
  ) THEN
    ALTER TABLE "CareShift"
      ADD CONSTRAINT "CareShift_careBookingId_fkey"
      FOREIGN KEY ("careBookingId") REFERENCES "care_bookings"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
