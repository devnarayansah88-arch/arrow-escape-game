import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Injects hashed JS/CSS bundle URLs and a deterministic build version
      // into dist/sw.js so the app shell launches reliably offline after first load.
      {
        name: 'inject-sw-precache',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const swPath = path.resolve(distDir, 'sw.js');
          const assetsDir = path.resolve(distDir, 'assets');
          if (!fs.existsSync(swPath)) {
            return;
          }
          const assetUrls: string[] = [];
          const allAssets: string[] = [];
          if (fs.existsSync(assetsDir)) {
            for (const entry of fs.readdirSync(assetsDir).sort()) {
              if (/\.(js|css|woff2?|png|svg)$/i.test(entry)) {
                allAssets.push(`/assets/${entry}`);
              }
            }
          }
          // Precache only core initial shell assets referenced by dist/index.html.
          // Lazy world/screen/modal chunks are cached on demand (Cache-First) by sw.js.
          const indexHtmlPath = path.resolve(distDir, 'index.html');
          if (fs.existsSync(indexHtmlPath)) {
            const html = fs.readFileSync(indexHtmlPath, 'utf8');
            const matches = html.match(/(?:\.)?\/assets\/[^"'?#\s>]+/g) ?? [];
            for (const m of matches) {
              const normalized = m.startsWith('./') ? m.slice(1) : m;
              if (!assetUrls.includes(normalized)) assetUrls.push(normalized);
            }
          }
          if (assetUrls.length === 0) {
            assetUrls.push(...allAssets);
          }
          // Deterministic version hash across ALL built assets so any chunk update rotates caches
          let hash = 2166136261;
          const seed = allAssets.join('|') || 'static';
          for (let i = 0; i < seed.length; i++) {
            hash ^= seed.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
          }
          const buildVersion = (hash >>> 0).toString(36);
          const rawSw = fs.readFileSync(swPath, 'utf8');
          const injected = rawSw
            .replace("'__BUILD_VERSION__'", JSON.stringify(buildVersion))
            .replace('/* __PRECACHE_ASSETS__ */ []', JSON.stringify(assetUrls));
          fs.writeFileSync(swPath, injected, 'utf8');
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
