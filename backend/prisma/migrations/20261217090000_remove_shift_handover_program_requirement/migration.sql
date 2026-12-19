-- Preserve historical values while allowing new handovers without a program.
ALTER TABLE `shift_handovers` MODIFY COLUMN `program` VARCHAR(8) NULL;
