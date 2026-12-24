# FocusDesk v37：嵌入统一工作台的手机显示优化

## 改动清单
- `<head>` 新增嵌入检测脚本：`window.top !== window.self` 时给 `<html>` 挂 `wb-embedded` 类（独立运行不受影响）。
- 「← 返回导航」浮动按钮加 `nav-back-fab` 类；嵌入时隐藏（外壳页签已承担应用切换）。
- 嵌入 + ≤860px：隐藏 topbar 中的 `#pageTitle`（视图名与底部页签高亮重复）与 `.topbar-stats`（今日统计随卡片视图重复显示）；topbar 保留菜单入口与 导出/导入/快速添加 功能按钮。
- 嵌入 + ≤860px：`.content` 底部留白提高到 `calc(96px + env(safe-area-inset-bottom))`，最后一条内容不再被固定页签遮住。
- 侧边栏底部版本号 v36 → v37。

## 数据兼容
纯显示层改动，不动数据、同步、墓碑任何一层。零迁移。

## 验证记录
- `npm run assemble` 构建通过；门户 `npx tsc --noEmit` 通过。
- dist 起 http 服务，390×844 移动视口逐页签截图复测：返回按钮不再出现、topbar 只剩功能按钮、无横向溢出（见会话记录）。
- 独立打开 /focusdesk/（非嵌入）：返回按钮与标题栏仍在。

## 已知限制
- 底部 8 页签收纳、滚动容器合并属第二批应用内部改造，未动。
