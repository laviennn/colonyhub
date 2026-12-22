import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // tsconfig keeps JSX for Next.js; the tests need it compiled.
  esbuild: { jsx: 'automatic' },
  test: {
    setupFiles: ['src/lib/__tests__/no-blob.setup.ts'],
    // The Postgres tests share one database and reset its schema.
    fileParallelism: false,
  },
});
