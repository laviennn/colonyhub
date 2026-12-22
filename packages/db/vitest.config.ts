import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The *.pg.test.ts files share one database and reset its schema.
    fileParallelism: false,
  },
});
