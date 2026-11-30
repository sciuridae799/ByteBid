import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Default to shared BOE environment so any developer can run `pnpm dev` out of the box.
// Override via VITE_API_TARGET / VITE_OPS_TARGET for isolated local or feature-lane previews.
const apiTarget = process.env.VITE_API_TARGET || 'http://118.145.147.65:8000'
const opsTarget = process.env.VITE_OPS_TARGET || apiTarget
const wsTarget = apiTarget.replace(/^http/, 'ws')

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api/v1/ops': {
        target: opsTarget,
        changeOrigin: true,
      },
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/ws': {
        target: wsTarget,
        ws: true,
        changeOrigin: true,
      },
      '/uploads': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/products': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
})
