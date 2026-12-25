import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 导航页部署在 gswdb.cn 根路径，base 保持 '/'
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        // 与 achieve 同口径的保守分包：根门户 480kB 已接近 500kB 告警线。
        // 函数形式原因见 achieve/vite.config.ts 注释。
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
