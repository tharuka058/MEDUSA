import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { Plugin } from 'vite'

// SafeShare text recognition files, served from MEDUSA's own origin so OCR never contacts a CDN.
// They are fetched only when someone asks for suggestions and are not part of the offline precache.
const ocrFiles: Record<string, string> = {
  'ocr/worker.min.js': 'tesseract.js/dist/worker.min.js',
  ...Object.fromEntries(['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((variant) =>
    [`ocr/core/tesseract-core-${variant}.wasm.js`, `tesseract.js-core/tesseract-core-${variant}.wasm.js`])),
  ...Object.fromEntries(['eng', 'sin', 'tam'].map((language) =>
    [`ocr/lang/${language}.traineddata.gz`, `@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`])),
}
const nodeModules = fileURLToPath(new URL('./node_modules/', import.meta.url))

function ocrAssets(): Plugin {
  return {
    name: 'medusa-ocr-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const source = ocrFiles[(request.url ?? '').split('?')[0].replace(/^\//, '')]
        if (!source) return next()
        response.setHeader('Content-Type', source.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        createReadStream(resolve(nodeModules, source)).pipe(response)
      })
    },
    async writeBundle({ dir }) {
      if (!dir) return
      for (const [target, source] of Object.entries(ocrFiles)) {
        await mkdir(dirname(resolve(dir, target)), { recursive: true })
        await copyFile(resolve(nodeModules, source), resolve(dir, target))
      }
    },
  }
}

export default defineConfig({
  preview: {
    proxy: {
      '/api/v1': { target: process.env.MEDUSA_PREVIEW_API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true },
    },
    headers: {
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' http://localhost:8000 http://127.0.0.1:8000; worker-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    },
  },
  plugins: [react(), tailwindcss(), ocrAssets(), {
    name: 'medusa-offline-shell',
    apply: 'build',
    async writeBundle({ dir }, bundle) {
      if (!dir) return
      const publicFiles = ['favicon.png', 'manifest.webmanifest', 'medusa-icon-192.png',
        'medusa-icon-512.png', 'offline-exit.html', 'calculator.html', 'calculator.js']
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
