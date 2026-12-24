-- ============================================================
-- 统一工作台一期：成就系统删除墓碑表
-- 背景：成就系统（achieve）的删除标记原本只存在执行删除操作的
--       浏览器 localStorage（work-s...-ids）。
--       另一台设备不知道删除发生过，会把本地残留记录重新 upsert
--       回云端，导致已删除记录"诈尸"复活。
-- 方案：与 fd_tombstones / sd_tombstones 同构的云端墓碑表。
--       删除前先写墓碑，写成功才物理删除；所有设备同步时拉取
--       墓碑并过滤本地与云端数据，保证删除不复活。
-- 红线：不改动 achievement_logs 等任何现有表结构与计分链路。
-- 执行：在 Supabase SQL Editor 手动执行一次（先于新版前端部署）。
--       前端对表不存在有容错（跳过墓碑过滤并告警），不会中断同步。
-- ============================================================

CREATE TABLE IF NOT EXISTS achieve_tombstones (
  id          TEXT        NOT NULL,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  table_name  TEXT        NOT NULL,   -- todos / check_in_projects / check_in_records / time_records / achievement_logs / inspirations / shop_items
  deleted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, table_name, id)
);

CREATE INDEX IF NOT EXISTS idx_achieve_tombstones_user
  ON achieve_tombstones (user_id, deleted_at);

ALTER TABLE achieve_tombstones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "achieve_tombstones_select_own" ON achieve_tombstones;
CREATE POLICY "achieve_tombstones_select_own" ON achieve_tombstones
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "achieve_tombstones_insert_own" ON achieve_tombstones;
CREATE POLICY "achieve_tombstones_insert_own" ON achieve_tombstones
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "achieve_tombstones_update_own" ON achieve_tombstones;
CREATE POLICY "achieve_tombstones_update_own" ON achieve_tombstones
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "achieve_tombstones_delete_own" ON achieve_tombstones;
CREATE POLICY "achieve_tombstones_delete_own" ON achieve_tombstones
  FOR DELETE USING (auth.uid() = user_id);

-- 30 天以前的墓碑由应用端定期清理（与 fd_tombstones 相同约定）：
-- DELETE FROM achieve_tombstones WHERE deleted_at < now() - interval '30 days';
