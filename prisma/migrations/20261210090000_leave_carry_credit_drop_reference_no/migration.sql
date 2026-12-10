-- Remove the reference number from legacy carry credits (ADR 0004 amendment 2026-12-10).
-- Owner decision: a grant or correction requires only the reason.
--
-- Data preservation: existing reference numbers are not discarded silently.
-- Before the columns are dropped, every non-empty referenceNo is appended to
-- the reason of the same row, in both tables, as a new line
-- "(เลขที่อ้างอิงเดิม: <ref>)". Credit rows and their latest revision were
-- written with the same values, so they stay consistent.
--
-- Append-only exception: leave_carry_credit_revisions is otherwise never
-- updated. This one-time schema migration rewrites `reason` of historical
-- revisions only to carry the dropped referenceNo value into the remaining
-- column; no other revision value changes and no row is deleted.
--
-- reason is TEXT; its 5-1000 character limit is application-level only.
-- CHAR(10 USING utf8mb4) is a newline that does not depend on sql_mode.

-- 1. Preserve existing reference numbers in reason.
UPDATE `leave_carry_credits`
SET `reason` = CONCAT(`reason`, CHAR(10 USING utf8mb4), '(เลขที่อ้างอิงเดิม: ', TRIM(`referenceNo`), ')')
WHERE CHAR_LENGTH(TRIM(`referenceNo`)) > 0;

UPDATE `leave_carry_credit_revisions`
SET `reason` = CONCAT(`reason`, CHAR(10 USING utf8mb4), '(เลขที่อ้างอิงเดิม: ', TRIM(`referenceNo`), ')')
WHERE CHAR_LENGTH(TRIM(`referenceNo`)) > 0;

-- 2. MySQL refuses to drop a column referenced by a CHECK constraint, so
--    replace the constraint with one that no longer mentions referenceNo.
ALTER TABLE `leave_carry_credits`
    DROP CHECK `leave_carry_credits_values_valid`;

ALTER TABLE `leave_carry_credits`
    ADD CONSTRAINT `leave_carry_credits_values_valid`
        CHECK (`halfDays` > 0 AND `leaveType` IN ('PERSONAL', 'VACATION'));

-- 3. Drop the columns.
ALTER TABLE `leave_carry_credits` DROP COLUMN `referenceNo`;

ALTER TABLE `leave_carry_credit_revisions` DROP COLUMN `referenceNo`;
