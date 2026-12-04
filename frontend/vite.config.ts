import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export default defineConfig({
  preview: {
    proxy: {
      '/api/v1': { target: process.env.MEDUSA_PREVIEW_API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true },
    },
    headers: {
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' http://localhost:8000 http://127.0.0.1:8000; worker-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    },
  },
  plugins: [react(), tailwindcss(), {
    name: 'medusa-offline-shell',
    apply: 'build',
    async writeBundle({ dir }, bundle) {
      if (!dir) return
      const publicFiles = ['favicon.png', 'manifest.webmanifest', 'medusa-icon-192.png',
        'medusa-icon-512.png', 'offline-exit.html']
      const filenames = [...Object.keys(bundle).filter((name) => name === 'index.html' || name.startsWith('assets/')), ...publicFiles].sort()
      const source = await readFile(new URL('./pwa/service-worker.js', import.meta.url), 'utf8')
      const digest = createHash('sha256').update(source)
      for (const filename of filenames) digest.update(filename).update(await readFile(resolve(dir, filename)))
      await writeFile(resolve(dir, 'sw.js'), source.replace('__MEDUSA_BUILD__', digest.digest('hex').slice(0, 24))
        .replace('__MEDUSA_ASSETS__', JSON.stringify(filenames.map((name) => `/${name}`))))
    },
  }],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
