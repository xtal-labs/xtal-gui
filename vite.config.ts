import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig(async ({ command, mode }): Promise<UserConfig> => {
  // Tauri sets this for beforeBuildCommand, including cross-builds on Apple Silicon.
  const intel = command === 'build' && (
    process.env.TAURI_ENV_TARGET_TRIPLE === 'x86_64-apple-darwin' || mode === 'mac-intel'
  );
  const webkit = intel ? await import('./build/intel-mac.ts') : undefined;
  return {
    plugins: [
      react(),
      webkit?.javascript(),
      tailwindcss(),
      visualizer({
        filename: 'bundle-stats.html',
        open: !webkit && !process.env.CI,
        gzipSize: true,
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    css: webkit?.css,
    clearScreen: false,
    server: {
      port: 5173,
      strictPort: true,
    },
    envPrefix: ['VITE_', 'TAURI_'],
    build: {
      // plugin-legacy sets the Intel target. esbuild cannot lower destructuring
      // for older Safari builds, so use Vite's Oxc minifier on this target.
      target: webkit ? undefined : 'baseline-widely-available',
      minify: process.env.TAURI_DEBUG ? false : webkit ? 'oxc' : 'esbuild',
      sourcemap: !!process.env.TAURI_DEBUG,
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('/components/Explorer/')) return 'explorer';
            if (id.includes('/components/Validator/')) return 'validator';
            if (id.includes('/components/Wallet/')) return 'wallet';
          },
        },
      },
    },
  };
});
