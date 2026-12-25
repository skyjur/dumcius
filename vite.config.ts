import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const basePath = process.env.VITE_BASE_PATH || '/dumcius/';

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'data/ekalba_gr_lt_minimal.json.gz',
        'data/ekalba_gr_lt_index.json.gz',
      ],
      manifest: {
        name: 'Senovės graikų–lietuvių žodynas',
        short_name: 'Graikų žodynas',
        description: 'Senovės graikų–lietuvių kalbų morfologinis žodynas',
        theme_color: '#78003F',
        background_color: '#FFFFFF',
        display: 'standalone',
        lang: 'lt',
        start_url: basePath,
        scope: basePath,
        icons: [
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,png,gz,webmanifest}'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
