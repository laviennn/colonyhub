import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  // No dbCredentials on purpose: drizzle-kit only generates SQL, and db:migrate applies it.
});
