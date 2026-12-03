-- Additive migration: configurable categories, busy status, sensitivity, title privacy, and special leave filter in CalendarFeed.
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "includeSpecial" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "includeVacationTitles" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "customSummary" TEXT;
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "categories" JSONB;
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "busyStatus" TEXT;
ALTER TABLE "CalendarFeed" ADD COLUMN IF NOT EXISTS "sensitivity" TEXT;
