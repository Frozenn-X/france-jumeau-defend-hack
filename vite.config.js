import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  appType: 'mpa', // Only known documents exist; never return home for arbitrary URLs.
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}', 'server/**/*.test.js'],
  },
  optimizeDeps: {
    force: true
  },
  preview: {
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.CI_API_PORT || 3001}`, changeOrigin: true } },
  },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
