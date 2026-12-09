/// <reference types="vitest/config" />
/// <reference types="node" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Texterkennung (E-13): Tesseract.js wird selbst gehostet unter `ocr/` ausgeliefert
 * (keine CDN, Sicherheitskonzept §5) und erst beim ersten Gebrauch geladen.
 */
function ocrAssets(): Plugin {
  const req = createRequire(import.meta.url);
  const tjs = dirname(req.resolve('tesseract.js/package.json'));
  const core = dirname(req.resolve('tesseract.js-core/package.json'));
  const deu = dirname(req.resolve('@tesseract.js-data/deu/package.json'));
  const files: Record<string, string> = {
    'ocr/worker.min.js': join(tjs, 'dist/worker.min.js'),
    'ocr/tesseract-core-lstm.wasm.js': join(core, 'tesseract-core-lstm.wasm.js'),
    'ocr/tesseract-core-simd-lstm.wasm.js': join(core, 'tesseract-core-simd-lstm.wasm.js'),
    'ocr/tesseract-core-relaxedsimd-lstm.wasm.js': join(core, 'tesseract-core-relaxedsimd-lstm.wasm.js'),
    'ocr/lang/deu.traineddata.gz': join(deu, '4.0.0_best_int/deu.traineddata.gz'),
    'ocr/LICENSE-tesseract.js.txt': join(tjs, 'LICENSE.md'),
    'ocr/LICENSE-tesseract.js-core.txt': join(core, 'LICENSE'),
    // Barcode-Erkennung (E-15): zxing-wasm wird gebündelt; Lizenztext mit ausliefern.
    'licenses/LICENSE-zxing-wasm.txt': join(process.cwd(), 'node_modules/zxing-wasm/LICENSE'),
  };
  return {
    name: 'myhome-ocr-assets',
    configureServer(server) {
      server.middlewares.use((rq, res, next) => {
        const m = /\/(ocr\/[\w./-]+)$/.exec((rq.url ?? '').split('?')[0]!);
        const f = m && files[m[1]!];
        if (!f) return next();
        res.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(readFileSync(f));
      });
    },
    generateBundle() {
      for (const [fileName, src] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source: readFileSync(src) });
    },
  };
}

// Hinweis: Die SQLite-Datenbank nutzt das VFS "opfs-sahpool" in einem Worker.
// Dafür sind KEINE COOP/COEP-Header nötig (anders als beim VFS "opfs").
export default defineConfig({
  base: './',
  plugins: [
    react(),
    ocrAssets(),
    VitePWA({
      registerType: 'prompt', // Updates nur nach Bestätigung (Sicherheitskonzept §5)
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'MyHome',
        short_name: 'MyHome',
        description: 'Persönliche Verwaltung für Finanzen, Haushalt, Wohnung und Smart Home',
        lang: 'de-DE',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Texterkennung nicht vorab laden; erst bei Gebrauch, dann offline verfügbar.
        globIgnores: ['ocr/**'],
        runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.includes('/ocr/'), handler: 'CacheFirst', options: { cacheName: 'myhome-ocr', expiration: { maxEntries: 10 } } }],
      },
    }),
  ],
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
