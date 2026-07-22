import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');

async function doBuild() {
  try {
    // 1. Build Popup
    console.log('Building popup...');
    await build({
      configFile: false,
      plugins: [react()],
      css: { postcss: { plugins: [tailwindcss(), autoprefixer()] } },
      build: {
        outDir: 'dist',
        emptyOutDir: true,
        rollupOptions: {
          input: {
            popup: resolve(__dirname, 'popup.html'),
          },
        },
      },
    });

    // 2. Build Content Script
    console.log('Building content script...');
    await build({
      configFile: false,
      plugins: [react()],
      css: { postcss: { plugins: [tailwindcss(), autoprefixer()] } },
      define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
      },
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        lib: {
          entry: resolve(__dirname, 'src/content/index.tsx'),
          name: 'content',
          formats: ['iife'],
          fileName: () => 'content.js',
        },
        rollupOptions: {
          output: {
            extend: true,
          },
        },
      },
    });

    // 3. Copy manifest.json
    console.log('Copying manifest.json...');
    fs.copyFileSync(
      resolve(__dirname, 'manifest.json'),
      resolve(__dirname, 'dist/manifest.json')
    );
    console.log('Build completed successfully!');
  } catch (error) {
    console.error('Build failed:', error);
    process.exit(1);
  }
}

doBuild();
