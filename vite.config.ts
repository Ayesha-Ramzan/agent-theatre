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
      '/api': 'http://localhost:4777',
      '/live': { target: 'ws://localhost:4777', ws: true },
    },
  },
}))
