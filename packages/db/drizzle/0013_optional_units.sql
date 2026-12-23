-- A scope with headings of its own (Track 08). Work and prices may belong to no unit. This only loosens
-- two rules: no row changes, and the version of the app before it keeps working.

-- Give up after three seconds when someone is writing to these tables: the whole file rolls back and
-- can be run again.
SET LOCAL lock_timeout = '3s';

ALTER TABLE "project_deliverables" ALTER COLUMN "unit" DROP NOT NULL;
ALTER TABLE "invoice_lines" DROP CONSTRAINT "invoice_lines_service_unit_check";
