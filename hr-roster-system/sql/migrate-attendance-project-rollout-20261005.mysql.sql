-- 项目考勤双模式切换配置；仅建空表，不自动启用任何项目。
-- 先核对现有表；CREATE IF NOT EXISTS 同时防止并发重复建表。
SET @rollout_config_exists = (SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendance_project_rollouts');
CREATE TABLE IF NOT EXISTS attendance_project_rollouts (
  company_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'LEGACY',
  punch_first_from DATE DEFAULT NULL,
  activated_by BIGINT DEFAULT NULL,
  activated_at DATETIME DEFAULT NULL,
  reason VARCHAR(255) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id,project_id),
  CONSTRAINT chk_attendance_rollout_status CHECK (
    status='LEGACY' OR (status='PUNCH_FIRST' AND punch_first_from IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目考勤模式切换配置';

SET @rollout_events_exists = (SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendance_project_rollout_events');
CREATE TABLE IF NOT EXISTS attendance_project_rollout_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  company_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  operator_id BIGINT NOT NULL,
  old_status VARCHAR(20) NOT NULL,
  new_status VARCHAR(20) NOT NULL,
  old_punch_first_from DATE DEFAULT NULL,
  new_punch_first_from DATE DEFAULT NULL,
  client_request_id VARCHAR(64) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_attendance_rollout_request (company_id,client_request_id),
  KEY idx_attendance_rollout_project_events (company_id,project_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目考勤模式切换审计事件';
