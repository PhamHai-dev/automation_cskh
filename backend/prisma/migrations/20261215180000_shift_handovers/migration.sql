-- CreateTable
CREATE TABLE `handover_shifts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `work_date` DATE NOT NULL,
    `ctv_id` INTEGER NOT NULL,
    `auto_send_time` VARCHAR(5) NULL,
    `start_time` VARCHAR(5) NULL,
    `end_time` VARCHAR(5) NULL,
    `closed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `handover_shifts_work_date_key`(`work_date`),
    INDEX `handover_shifts_ctv_id_work_date_idx`(`ctv_id`, `work_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shift_handovers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shift_id` INTEGER NULL,
    `cs_id` INTEGER NOT NULL,
    `created_by_id` INTEGER NOT NULL,
    `enrollment_id` INTEGER NULL,
    `work_date` DATE NOT NULL,
    `origin` ENUM('DAY', 'NIGHT') NOT NULL,
    `state` ENUM('DRAFT', 'SENT', 'RETURNED', 'NEEDS_INFO') NOT NULL,
    `program` VARCHAR(8) NOT NULL,
    `subject_code` VARCHAR(191) NULL,
    `subject_name` VARCHAR(191) NULL,
    `issue` TEXT NOT NULL,
    `situation` ENUM('COMPLETE', 'INCOMPLETE') NULL,
    `night_note` TEXT NULL,
    `cvht_result` ENUM('PENDING', 'IN_PROGRESS', 'DONE') NULL,
    `handling` TEXT NULL,
    `due_at` DATETIME(3) NULL,
    `info_request` TEXT NULL,
    `sent_at` DATETIME(3) NULL,
    `returned_at` DATETIME(3) NULL,
    `import_key` VARCHAR(64) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shift_handovers_import_key_key`(`import_key`),
    INDEX `shift_handovers_cs_id_work_date_idx`(`cs_id`, `work_date`),
    INDEX `shift_handovers_shift_id_state_idx`(`shift_id`, `state`),
    INDEX `shift_handovers_state_work_date_idx`(`state`, `work_date`),
    INDEX `shift_handovers_created_by_id_idx`(`created_by_id`),
    INDEX `shift_handovers_enrollment_id_idx`(`enrollment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `handover_shifts` ADD CONSTRAINT `handover_shifts_ctv_id_fkey` FOREIGN KEY (`ctv_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shift_handovers` ADD CONSTRAINT `shift_handovers_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `handover_shifts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shift_handovers` ADD CONSTRAINT `shift_handovers_cs_id_fkey` FOREIGN KEY (`cs_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shift_handovers` ADD CONSTRAINT `shift_handovers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shift_handovers` ADD CONSTRAINT `shift_handovers_enrollment_id_fkey` FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

