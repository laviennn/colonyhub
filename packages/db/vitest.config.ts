import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The Postgres tests share one database and reset its schema.
    fileParallelism: false,
  },
});
