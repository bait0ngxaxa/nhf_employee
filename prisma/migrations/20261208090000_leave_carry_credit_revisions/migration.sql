-- Append-only legacy carry credit revision history (ADR 0004). Additive: one new table.
-- Audit logs are purged after 90 days (ADR 0003), so the durable grant/correction
-- history, including the free-text reasons, lives here and not in audit_logs.
-- CreateTable
CREATE TABLE `leave_carry_credit_revisions` (
    `id` VARCHAR(191) NOT NULL,
    `carryCreditId` VARCHAR(191) NOT NULL,
    `halfDays` INTEGER NOT NULL,
    `referenceNo` VARCHAR(100) NOT NULL,
    `reason` TEXT NOT NULL,
    `correctionReason` TEXT NULL,
    `changedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `leave_carry_credit_revisions_carryCreditId_createdAt_idx`(`carryCreditId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `leave_carry_credit_revisions` ADD CONSTRAINT `leave_carry_credit_revisions_carryCreditId_fkey` FOREIGN KEY (`carryCreditId`) REFERENCES `leave_carry_credits`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce the business invariant at the database boundary.
ALTER TABLE `leave_carry_credit_revisions`
    ADD CONSTRAINT `leave_carry_credit_revisions_values_valid`
        CHECK (`halfDays` > 0);
