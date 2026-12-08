SET NAMES utf8mb4;
USE hr_roster;

-- 文件：sql/migrate-attendance-correction-project-20261012.mysql.sql；只增可空字段与索引，不回填历史申请。
SET @schema_name = DATABASE();
SET @table_name = 'attendance_correction_requests';
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=@schema_name AND TABLE_NAME=@table_name AND COLUMN_NAME='project_id')=0,
  'ALTER TABLE attendance_correction_requests ADD COLUMN project_id BIGINT DEFAULT NULL AFTER employee_id', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=@schema_name AND TABLE_NAME=@table_name AND INDEX_NAME='idx_attendance_correction_project')=0,
  'ALTER TABLE attendance_correction_requests ADD KEY idx_attendance_correction_project (company_id, project_id, status, shift_date)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
