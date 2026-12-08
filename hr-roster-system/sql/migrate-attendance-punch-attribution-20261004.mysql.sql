-- 打卡归属与考勤输入版本迁移；重复执行不改写已有业务记录。

CREATE TABLE IF NOT EXISTS attendance_punch_attributions (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  company_id BIGINT NOT NULL,
  punch_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  work_date DATE NOT NULL,
  shift_type VARCHAR(10) DEFAULT NULL,
  status VARCHAR(20) NOT NULL,
  reason VARCHAR(255) DEFAULT NULL,
  resolved_by BIGINT DEFAULT NULL,
  resolved_at DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_company_punch (company_id,punch_id),
  KEY idx_project_work_date_status (company_id,project_id,work_date,status),
  KEY idx_company_work_date_shift (company_id,work_date,shift_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='原始打卡的项目班次工作日归属';

CREATE TABLE IF NOT EXISTS attendance_punch_attribution_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  company_id BIGINT NOT NULL,
  punch_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  old_work_date DATE NOT NULL,
  new_work_date DATE NOT NULL,
  old_shift_type VARCHAR(10) DEFAULT NULL,
  new_shift_type VARCHAR(10) NOT NULL,
  client_request_id VARCHAR(64) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  operated_by BIGINT NOT NULL,
  operated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_attribution_review_request (company_id,client_request_id),
  KEY idx_attribution_review_punch (company_id,punch_id,operated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='打卡归属核实事件';

CREATE TABLE IF NOT EXISTS attendance_day_revisions (
  company_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  work_date DATE NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id,project_id,work_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目工作日考勤输入版本';

SET @schema_name = DATABASE();
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=@schema_name AND TABLE_NAME='attendance_punches' AND COLUMN_NAME='request_fingerprint')=0,
  'ALTER TABLE attendance_punches ADD COLUMN request_fingerprint CHAR(64) DEFAULT NULL AFTER client_request_id',
  'SELECT 1');
PREPARE attendance_punch_fingerprint_stmt FROM @ddl;
EXECUTE attendance_punch_fingerprint_stmt;
DEALLOCATE PREPARE attendance_punch_fingerprint_stmt;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=@schema_name AND TABLE_NAME='attendance_schedules' AND COLUMN_NAME='schedule_origin')=0,
  'ALTER TABLE attendance_schedules ADD COLUMN schedule_origin VARCHAR(20) NOT NULL DEFAULT ''LEGACY'' AFTER schedule_status',
  'SELECT 1');
PREPARE attendance_origin_stmt FROM @ddl;
EXECUTE attendance_origin_stmt;
DEALLOCATE PREPARE attendance_origin_stmt;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=@schema_name AND TABLE_NAME='attendance_daily_closures' AND COLUMN_NAME='input_revision')=0,
  'ALTER TABLE attendance_daily_closures ADD COLUMN input_revision BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER version_no',
  'SELECT 1');
PREPARE attendance_revision_stmt FROM @ddl;
EXECUTE attendance_revision_stmt;
DEALLOCATE PREPARE attendance_revision_stmt;
