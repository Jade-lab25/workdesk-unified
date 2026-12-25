# 云端下载分页修复（db-max-rows=1000 截断）

日期：2026-12-25 ｜ 背景：`D:\Hermes\成就值口径差调查.md` 真 bug①

## 问题
线上 Supabase PostgREST 配置 `db-max-rows=1000`：任何不带 `.range()` 的整表 select
最多返回 1000 行（实测 limit=2000 仍只回 1000，content-range `0-999/*`）。
同步层的 21 处 `getAll` 全部无分页 → 新设备/清缓存后最老数据静默丢失：
成就流水只拿到 1001/1260 条，成就值显示 701 而实际 1098。云端零丢失，纯读路径缺陷。

## 修复
- `src/sync/database.ts` 与 `achieve/src/supabase/database.ts` 各新增 `fetchAllPages(build)`：
  以 1000 行为一页循环 `.range(from, to)`，直到返回不足一页；
  中途出错整体报失败（返回 `data:null`），调用方按既有失败路径处理，**绝不把半截数据当全量合并**；
  20 万行保险丝防死循环。
- 两份文件共 21 处 `getAll` 全部改为经 `fetchAllPages`；
- `src/sync/utils/tombstones.ts` 的 `fetchTombstones` 一并分页（墓碑长期累积同样会撞上限，漏拿会让已删记录复活）；
- 单测 `tests/fetch-all-pages-test.mjs`（`npm run test:pagination`）：2500 行取全 3 页无重漏、
  空表 1 页即停、整页边界多探 1 次、中途出错整体失败。

## 验证
- tsc 双端 0 错；achieve `npm test` 7 套件全绿；根 build+assemble 正常；
- **真实云端 E2E**（已登录会话）：修复后 `achievementLogs` 1001→**1260（全量）**，
  `totalEarned 3941 / totalSpent 2843 / totalAchievements 1098` 与云端 REST 全量口径一致。

## 已知边界
- 写路径（upsert/insert、`.in()` 批量 ≤500、`userStats.get`）单次结果天然 <1000 行，不受影响；
- `user_stats` 跨设备 LWW 覆盖（调查真 bug②）本次未动，属低危显示层问题。
