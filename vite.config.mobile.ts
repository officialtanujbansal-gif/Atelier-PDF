import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

// Build for the Android app. Same app code as the web build (src/), plus the phone layer in mobile/.
// Output goes to dist-mobile/ (index.html is created from mobile.html) and is what Capacitor packages.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'mobile-index-html',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const out = path.resolve(__dirname, 'dist-mobile');
        const from = path.join(out, 'mobile.html');
        if (fs.existsSync(from)) fs.renameSync(from, path.join(out, 'index.html'));
      },
    },
  ],
  resolve: {alias: {'@': path.resolve(__dirname, '.')}},
  build: {
    outDir: 'dist-mobile',
    emptyOutDir: true,
    rollupOptions: {input: path.resolve(__dirname, 'mobile.html')},
  },
});
