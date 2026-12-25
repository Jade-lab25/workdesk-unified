# FocusDesk v41 — 拆解叶子任务补计时入口

## 用户报障
2026-12-25 11:51，用户真实登录后截图：今日重点 3 项（【bug修复】在途库存要计算 / 3 欧税金计算 / 将最新版 FBA 预算表的 Python 代码写入程序）均无 ▶，「页面还是修改前的样子」。

## 根因（不是缓存）
这 3 张卡全部是**目标拆解产生的叶子子任务**（带「拆解」标签，渲染走 `renderTodayItemHTML` 的 `it.isSub` 分支）。v39/v40 的 ▶ 只加在未拆解主任务卡上——当初判断「叶子 id 不稳定」而刻意跳过。实测叶子对象自带稳定 `id`（拆解时生成，形如 `r_xxxx`），判断不成立。用户日常任务主体恰恰是拆解叶子，等于按钮装在了他看不见的地方。

## 改动（仅 focusdesk/index.html）
1. `renderToday` isSub 项构造时携带 `leafId: leaf.id`。
2. `renderTodayItemHTML` isSub 分支插入与主卡相同的计时 UI 块：无进行中 → ▶（data-id=leafId，data-task=叶子标题）；有进行中 → 红「⏱ 计时中」徽章 + ■；当日已计 → 「今日已计」标签。条件 `it.leafId && window.top!==window.self`。
3. `[data-act="timer"]` 绑定改为标题优先取 `data-task`（叶子不在 State.records，原查表逻辑取不到），postMessage 载荷改用局部变量 id/title（顺带消灭一处 `r` 可能 undefined 的崩溃点）。
4. 侧边栏版本 v40 → v41。

停止通道、成就侧、账本（按 content 聚合天然兼容）零改动。

## 验证（workdesk-qa，本地模式，真实数据形态 46 条）
- 渲染：17 张今日卡全部出现 ▶（含 14 张拆解叶子卡），用户截图三张卡逐一命中。
- 全链路：点叶子 ▶ → 成就挂载、`time_records` 新增 `{source:'focusdesk', sourceId:r_0m49…}` 未闭合记录 → 切回目标卡上徽章 0:09 跳秒 → 点 ■ → 记录闭合、页签未动、徽章消失、显示「今日已计 17秒」、恢复 ▶。
- `extract-inline-scripts.js` 语法 OK；根 build + assemble 通过。

## 已知边界
- 叶子在拆解计划中被删除重建会换 id → 该段历史计时仍在成就记录里（content=叶子标题），账本按标题聚合不受影响。
- 用户浏览器若仍见旧版：`python -m http.server` 无 Cache-Control，需 Ctrl+F5 强刷一次；正式发布时 index.html 必须配 no-cache（三期遗留项）。
