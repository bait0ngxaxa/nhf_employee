-- CreateTable
CREATE TABLE `leave_holiday_snapshots` (
    `id` VARCHAR(191) NOT NULL,
    `year` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `source` ENUM('GOOGLE_TH', 'GOOGLE_EN') NOT NULL,
    `contentHash` CHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `leave_holiday_snapshots_year_version_key`(`year`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_holiday_events` (
    `id` VARCHAR(191) NOT NULL,
    `snapshotId` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `name` VARCHAR(500) NOT NULL,
    `classification` ENUM('public-holiday', 'observance', 'unverified') NOT NULL,
    `identity` CHAR(64) NOT NULL,

    INDEX `leave_holiday_events_snapshotId_date_idx`(`snapshotId`, `date`),
    INDEX `leave_holiday_events_snapshotId_classification_date_idx`(`snapshotId`, `classification`, `date`),
    UNIQUE INDEX `leave_holiday_events_snapshotId_identity_key`(`snapshotId`, `identity`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_holiday_states` (
    `year` INTEGER NOT NULL,
    `activeVersion` INTEGER NULL,
    `attempt` CHAR(36) NOT NULL,
    `attemptedAt` DATETIME(3) NOT NULL,
    `verifiedAt` DATETIME(3) NULL,
    `verifiedBy` ENUM('GOOGLE_TH', 'GOOGLE_EN') NULL,
    `outcome` VARCHAR(16) NOT NULL,
    `failure` VARCHAR(64) NULL,

    UNIQUE INDEX `leave_holiday_states_year_activeVersion_key`(`year`, `activeVersion`),
    PRIMARY KEY (`year`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `leave_holiday_events` ADD CONSTRAINT `leave_holiday_events_snapshotId_fkey` FOREIGN KEY (`snapshotId`) REFERENCES `leave_holiday_snapshots`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `leave_holiday_states` ADD CONSTRAINT `leave_holiday_states_year_activeVersion_fkey` FOREIGN KEY (`year`, `activeVersion`) REFERENCES `leave_holiday_snapshots`(`year`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT;
