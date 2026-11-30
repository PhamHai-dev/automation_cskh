-- The Prisma schema declares this index for class roster and scope queries.
SET @ddl = IF(
    EXISTS (
        SELECT 1 FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'enrollment_classes'
          AND INDEX_NAME = 'enrollment_classes_class_id_status_idx'
    ),
    'SELECT 1',
    'CREATE INDEX `enrollment_classes_class_id_status_idx` ON `enrollment_classes`(`class_id`, `status`)'
);
PREPARE release_stmt FROM @ddl;
EXECUTE release_stmt;
DEALLOCATE PREPARE release_stmt;
