import { expect, it } from 'vitest';

// Skipped Postgres tests look like passing ones, so CI must fail when the database is not configured.
it('CI runs the Postgres tests', () => {
  if (process.env.CI) expect(process.env.BUSINESS_TEST_DATABASE_URL).toBeTruthy();
});
