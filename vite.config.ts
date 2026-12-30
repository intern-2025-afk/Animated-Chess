import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const WORKER_TARGET = process.env.VITE_DEV_WORKER_TARGET || 'http://127.0.0.1:8787';

function pwaPrecacheManifestPlugin(): Plugin {
  return {
    name: 'chess-pwa-precache-manifest',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve('dist');
      if (!fs.existsSync(distDir)) return;

      const coreShell = new Set<string>([
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/assets/logo.svg',
        '/assets/bg-pattern.svg',
        '/assets/icon-192.png',
        '/assets/icon-512.png',
      ]);

      const assetsDir = path.join(distDir, 'assets');
      const fontsDir = path.join(distDir, 'fonts');
      if (fs.existsSync(fontsDir)) {
        for (const file of fs.readdirSync(fontsDir)) {
          if (file.endsWith('.woff2')) {
            coreShell.add(`/fonts/${file}`);
          }
        }
      }
      if (fs.existsSync(assetsDir)) {
        for (const entry of fs.readdirSync(assetsDir)) {
          if (entry.endsWith('.js') || entry.endsWith('.css')) {
            coreShell.add(`/assets/${entry}`);
          }
        }
        for (const thumbDir of ['avatars/thumbs', 'bots/thumbs']) {
          const full = path.join(assetsDir, thumbDir);
          if (!fs.existsSync(full)) continue;
          for (const file of fs.readdirSync(full)) {
            if (file.endsWith('.webp')) {
              coreShell.add(`/assets/${thumbDir}/${file}`);
            }
          }
        }
      }

      const onDemandLarge: string[] = [
        '/stockfish/stockfish.wasm.js',
        '/stockfish/stockfish.wasm',
        '/assets/audio/sfx-sprite.mp3',
        '/assets/audio/sfx-sprite.webm',
      ];
      for (const level of ['medium', 'high']) {
        const sheetDir = path.join(assetsDir, 'sheets', level);
        if (!fs.existsSync(sheetDir)) continue;
        for (const file of fs.readdirSync(sheetDir)) {
          if (file.endsWith('.json') || file.endsWith('.webp')) {
            onDemandLarge.push(`/assets/sheets/${level}/${file}`);
          }
        }
      }

      const manifest = {
        version: Date.now().toString(36),
        coreShell: Array.from(coreShell),
        onDemandLarge,
      };
      fs.writeFileSync(path.join(distDir, 'pwa-precache.json'), JSON.stringify(manifest, null, 2));

      // Generate live license endpoints at build time from the single root sources
      const licenseSrc = path.resolve('LICENSE');
      const artworkSrc = path.resolve('ARTWORK-LICENSE.md');
      if (fs.existsSync(licenseSrc)) {
        fs.copyFileSync(licenseSrc, path.join(distDir, 'LICENSE.txt'));
      }
      if (fs.existsSync(artworkSrc)) {
        fs.copyFileSync(artworkSrc, path.join(distDir, 'ARTWORK-LICENSE.md'));
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/LICENSE.txt') {
          const p = path.resolve('LICENSE');
          if (fs.existsSync(p)) {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(fs.readFileSync(p));
            return;
          }
        }
        if (req.url === '/ARTWORK-LICENSE.md') {
          const p = path.resolve('ARTWORK-LICENSE.md');
          if (fs.existsSync(p)) {
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            res.end(fs.readFileSync(p));
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), pwaPrecacheManifestPlugin()],
  server: {
    proxy: {
      '/api': {
        target: WORKER_TARGET,
        changeOrigin: true,
      },
      '/ws': {
        target: WORKER_TARGET,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
