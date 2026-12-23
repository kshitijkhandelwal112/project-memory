import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** Decoders and fonts the PDF viewer loads when a document needs them. */
function copyPdfFiles(): Plugin {
  return {
    name: 'copy-pdf-files',
    configResolved() {
      for (const dir of ['wasm', 'standard_fonts']) cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdf/${dir}`, { recursive: true })
    },
  }
}

/**
 * Lets the browser itself guarantee that nothing leaves: "connect-src 'self'" means
 * a page of this app cannot send data to any other server, not even by mistake.
 */
const CSP = [
  "default-src 'self'", "connect-src 'self' blob: data:", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self' data:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ')
function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  }
}

/** Writes dist/sw.js, which keeps a copy of all app files so the app opens without internet. */
function offlineCopy(): Plugin {
  return {
    name: 'offline-copy',
    apply: 'build',
    closeBundle() {
      const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).filter((f) => !f.endsWith('sw.js')).sort()
      const hash = createHash('sha256')
      for (const f of files) hash.update(f).update(readFileSync(f))
      const list = files.map((f) => relative('dist', f).replaceAll('\\', '/')).map((f) => (f === 'index.html' ? './' : f))
      writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('[/* FILES */]', JSON.stringify(list)))
    },
  }
}

export default defineConfig({
  base: './', // works at any address, such as https://name.github.io/project-memory/
  plugins: [react(), tailwindcss(), copyPdfFiles(), contentSecurityPolicy(), offlineCopy()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  // Browsers keep data per address, and the port is part of the address. Fixed ports mean
  // your projects are always found again; development has its own port, so its own data.
  preview: { port: 5173, strictPort: true, host: 'localhost' },
  server: { port: 5174, strictPort: true, host: 'localhost' },
})
