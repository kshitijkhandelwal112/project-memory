import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// The OCR engine is served from our own site, so screenshots and the engine that
// reads them never involve a third-party server.
function copyOcrFiles(): Plugin {
  return {
    name: 'copy-ocr-files',
    configResolved() {
      mkdirSync('public/ocr', { recursive: true })
      cpSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js')
      for (const f of ['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm']) {
        cpSync(`node_modules/tesseract.js-core/${f}.wasm.js`, `public/ocr/${f}.wasm.js`)
      }
      cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'public/ocr/eng.traineddata.gz')
    },
  }
}

// Browser security rules, written for exactly the Supabase address this build uses.
function securityHeaders(supabaseUrl: string): Plugin {
  return {
    name: 'security-headers',
    apply: 'build',
    closeBundle() {
      const supabase = supabaseUrl ? `${new URL(supabaseUrl).origin} ${new URL(supabaseUrl).origin.replace(/^http/, 'ws')}` : ''
      const csp = [
        "default-src 'self'", `connect-src 'self' blob: data: ${supabase}`.trim(),
        "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:", "font-src 'self' data:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
      ].join('; ')
      writeFileSync('dist/_headers', `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), 'VITE_') }
  return {
    plugins: [react(), tailwindcss(), copyOcrFiles(), securityHeaders(env.VITE_SUPABASE_URL ?? '')],
    // `npm run dev:worker` runs the AI Worker on this port during development.
    server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
    build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  }
})
