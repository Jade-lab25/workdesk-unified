-- ============================================================
-- FocusDesk v36：fd_habits / fd_habit_logs 扩展，支持短期挑战
-- 2026-12
-- 背景：v36 新增短期挑战（kind=challenge）与打卡数量/感悟（amount/note）。
--       旧表只存 weekday/count 长期打卡，habitToRow/habitFromRow 会裁掉新字段，
--       首次云同步后本机挑战被静默降级为无周期的死项目、amount/note 丢失。
--       本迁移加列并放宽 mode 约束，使新字段可随现有 upsert/fetch 链路完整上云。
-- 可重复执行（幂等，全部 IF NOT EXISTS / DROP IF EXISTS）。
-- ============================================================

-- ── 1. fd_habits 加列 ──
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'habit';
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS closed_at TEXT;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS result TEXT;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS start_date TEXT;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS end_date TEXT;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS cadence TEXT NOT NULL DEFAULT 'daily';
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS per_week INTEGER;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS day_target INTEGER;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS amount_target DOUBLE PRECISION;
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS amount_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE fd_habits ADD COLUMN IF NOT EXISTS note_required BOOLEAN NOT NULL DEFAULT false;

-- 放宽 mode 约束：新增 challenge
ALTER TABLE fd_habits DROP CONSTRAINT IF EXISTS fd_habits_mode_check;
ALTER TABLE fd_habits ADD CONSTRAINT fd_habits_mode_check
  CHECK (mode IN ('weekday', 'count', 'challenge'));

-- 可选：kind / status 约束（不强制，保持向前兼容旧客户端写入）
ALTER TABLE fd_habits DROP CONSTRAINT IF EXISTS fd_habits_kind_check;
ALTER TABLE fd_habits ADD CONSTRAINT fd_habits_kind_check
  CHECK (kind IN ('habit', 'challenge'));
ALTER TABLE fd_habits DROP CONSTRAINT IF EXISTS fd_habits_status_check;
ALTER TABLE fd_habits ADD CONSTRAINT fd_habits_status_check
  CHECK (status IN ('active', 'closed'));

-- ── 2. fd_habit_logs 加列：每次打卡的数量与感悟 ──
ALTER TABLE fd_habit_logs ADD COLUMN IF NOT EXISTS amount DOUBLE PRECISION;
ALTER TABLE fd_habit_logs ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

-- ── 3. 数据卫生：补 (habit_id, log_date) 唯一索引 ──
-- 注释一直声称该组合唯一但未建约束；双端同日打卡会留重复行（本地 merge 已去重，不影响界面）。
-- 仅在不存在重复时创建；若已有重复，先人工清理再建。
CREATE UNIQUE INDEX IF NOT EXISTS idx_fd_habit_logs_habit_date
  ON fd_habit_logs (user_id, habit_id, log_date);
