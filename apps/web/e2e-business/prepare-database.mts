import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { planSeed, runSeed } from '@colonyhub/db/seed';

/**
 * Wipes the database, applies every migration and adds the first superadmin. The config runs it as part
 * of the command that starts the Command Center: once per run, and before any server can connect.
 */
const databaseUrl = process.env.DATABASE_URL ?? '';
// Checks once more that the database may be wiped.
await resetBusinessTestDatabase(databaseUrl);
await runSeed(planSeed(databaseUrl, process.env), () => {});
process.exit(0);
