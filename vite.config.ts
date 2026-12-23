import {defineConfig} from 'vite'

// 静态站：base 用相对路径，dist 可直接丢到任何子目录；离线单文件由 scripts/build-offline.mjs 生成。
export default defineConfig({
  base: './',
  server: {host: '127.0.0.1', port: 5173, strictPort: false},
  preview: {host: '127.0.0.1', port: 4173, strictPort: false},
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 4096,
    rollupOptions: {output: {manualChunks: undefined}},
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
} as any)
