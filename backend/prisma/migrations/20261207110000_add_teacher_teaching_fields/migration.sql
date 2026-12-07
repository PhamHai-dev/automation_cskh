ALTER TABLE `teachers`
    ADD COLUMN `teaching_program` ENUM('KAIWA', 'JLPT', 'KAIWA_AND_JLPT') NULL,
    ADD COLUMN `teaching_level` VARCHAR(191) NULL;
