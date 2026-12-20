-- Stop before changing business tables if any request has no historical provenance.
CREATE TEMPORARY TABLE leave_requests_must_be_empty (guard_id INT PRIMARY KEY);
INSERT INTO leave_requests_must_be_empty VALUES (1);
INSERT INTO leave_requests_must_be_empty SELECT 1 FROM leave_requests LIMIT 1;
DROP TEMPORARY TABLE leave_requests_must_be_empty;

ALTER TABLE leave_requests
    ADD COLUMN holidaySnapshotId VARCHAR(191) NOT NULL,
    ADD INDEX leave_requests_holidaySnapshotId_idx (holidaySnapshotId),
    ADD CONSTRAINT leave_requests_holidaySnapshotId_fkey FOREIGN KEY (holidaySnapshotId)
        REFERENCES leave_holiday_snapshots(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
