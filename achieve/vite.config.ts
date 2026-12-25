import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 轻量路径：Achievement 部署在 gswdb.cn/achieve 子路径，base 必须为 /achieve/
export default defineConfig({
  plugins: [react()],
  base: '/achieve/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        // 保守分包：把大体积第三方库拆成独立 chunk，消除 >500kB 告警，
        // 且这些库几乎不随业务代码变动，利于浏览器长期缓存。
        // 用函数形式：react 19 的入口在 react-dom/client（对象形式只匹配包主入口，
        // 拆不走 react-dom）；按 node_modules 路径归类可覆盖全部子路径依赖。
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          const p = id.replace(/\\/g, '/');
          if (/@supabase\//.test(p)) return 'supabase';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(p)) return 'react-vendor';
          return undefined;
        },
      },
    },
  },
})