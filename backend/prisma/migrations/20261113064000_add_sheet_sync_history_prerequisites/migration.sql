-- Add the sheet-sync history objects before the activity index and backup migrations reference them.
-- Projects that already have the config columns from a schema sync retain their existing values.

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'flow_type'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `flow_type` VARCHAR(191) NOT NULL DEFAULT ''STUDENT_MASTER''');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'source_type'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `source_type` VARCHAR(191) NOT NULL DEFAULT ''GOOGLE_SHEET''');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'sheet_gid'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `sheet_gid` VARCHAR(191) NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'sync_year'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `sync_year` INTEGER NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'filter_config'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `filter_config` JSON NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'target_student_external_id'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `target_student_external_id` VARCHAR(191) NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'target_student_name'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `target_student_name` VARCHAR(191) NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'target_class_code'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `target_class_code` VARCHAR(191) NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

SET @ddl = IF(EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'google_sheet_sync_configs' AND COLUMN_NAME = 'target_teacher_code'), 'SELECT 1', 'ALTER TABLE `google_sheet_sync_configs` ADD COLUMN `target_teacher_code` VARCHAR(191) NULL');
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;

CREATE TABLE IF NOT EXISTS `google_sheet_sync_runs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `config_id` INTEGER NOT NULL,
    `config_code` VARCHAR(191) NOT NULL,
    `config_name` VARCHAR(191) NOT NULL,
    `flow_type` VARCHAR(191) NOT NULL,
    `program_type` VARCHAR(191) NOT NULL,
    `trigger_type` VARCHAR(191) NOT NULL DEFAULT 'MANUAL',
    `status` VARCHAR(191) NOT NULL DEFAULT 'SUCCESS',
    `sync_year` INTEGER NULL,
    `filter_snapshot` JSON NULL,
    `total_rows` INTEGER NOT NULL DEFAULT 0,
    `created_count` INTEGER NOT NULL DEFAULT 0,
    `updated_count` INTEGER NOT NULL DEFAULT 0,
    `unchanged_count` INTEGER NOT NULL DEFAULT 0,
    `conflict_count` INTEGER NOT NULL DEFAULT 0,
    `failed_count` INTEGER NOT NULL DEFAULT 0,
    `rolled_back_count` INTEGER NOT NULL DEFAULT 0,
    `duration_ms` INTEGER NOT NULL DEFAULT 0,
    `error_message` TEXT NULL,
    `triggered_by_id` INTEGER NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,
    `rolled_back_at` DATETIME(3) NULL,

    INDEX `google_sheet_sync_runs_config_id_started_at_idx`(`config_id`, `started_at`),
    INDEX `google_sheet_sync_runs_flow_type_program_type_started_at_idx`(`flow_type`, `program_type`, `started_at`),
    INDEX `google_sheet_sync_runs_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `google_sheet_sync_run_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `run_id` INTEGER NOT NULL,
    `row_number` INTEGER NULL,
    `external_id` VARCHAR(191) NULL,
    `student_name` VARCHAR(191) NULL,
    `class_code` VARCHAR(191) NULL,
    `entity_type` VARCHAR(191) NOT NULL,
    `entity_id` VARCHAR(191) NULL,
    `action` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'APPLIED',
    `summary_text` TEXT NULL,
    `field_diffs` JSON NULL,
    `before_snapshot` JSON NULL,
    `after_snapshot` JSON NULL,
    `warnings` JSON NULL,
    `error_message` TEXT NULL,
    `rolled_back_at` DATETIME(3) NULL,
    `rolled_back_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `google_sheet_sync_run_items_run_id_action_idx`(`run_id`, `action`),
    INDEX `google_sheet_sync_run_items_external_id_idx`(`external_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
