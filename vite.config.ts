import { defineConfig, loadEnv } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // `npm run dev:local` and the e2e tests must never reach the production backend.
  const supabaseUrl = loadEnv(mode, '.').VITE_SUPABASE_URL;
  if (mode === 'localstack' && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(supabaseUrl ?? '')) {
    throw new Error('localstack mode needs a local VITE_SUPABASE_URL. Run npm run local:start.');
  }
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': '/src',
      },
    },
    test: {
      environment: 'jsdom',
      alias: {
        '@/': new URL('./src/', import.meta.url).pathname,
      },
      restoreMocks: true,
      setupFiles: ['./tests/setup.ts'],
      exclude: [...configDefaults.exclude, 'e2e/**'],
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three', test: /node_modules\/three\// },
              { name: 'react-three', test: /node_modules\/@react-three\/(?:fiber|drei)\// },
              { name: 'supabase', test: /node_modules\/@supabase\// },
              { name: 'tiptap', test: /node_modules\/@tiptap\// },
            ],
          },
        },
      },
    },
  };
});
