import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => ({
  root: 'web',
  base: mode === 'demo' ? './' : '/',
  plugins: [react(), tailwindcss()],
  build: { outDir: mode === 'demo' ? '../dist/pages' : '../dist/web', emptyOutDir: true },
  server: {
    port: 5180,
    proxy: {
      '/api': 'http://127.0.0.1:4777',
      '/live': { target: 'ws://127.0.0.1:4777', ws: true },
    },
  },
}))
