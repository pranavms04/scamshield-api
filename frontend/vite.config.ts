/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The dev server forwards API calls to FastAPI, so the browser sees one origin (no CORS, no hard-coded URLs).
const API = process.env.VITE_API_PROXY ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    testTimeout: 20_000, // CI runners are several times slower than a laptop
  },
  server: {
    port: 5173,
    proxy: { '/v1': API, '/health': API, '/docs': API, '/openapi.json': API },
  },
})
