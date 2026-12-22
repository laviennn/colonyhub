import { parseArgs } from 'node:util';
import { INSIGHT_CATEGORIES } from '@colonyhub/content';
import { hashPassword } from './auth';
import { getPostgresDb, hasDatabaseUrl } from './client';
import { assertConfirmed, isLocalDatabase, isMainModule, redactSecrets } from './migrate';
import { listRoles } from './repository';
import { authors, categories, siteSettings, users } from './schema';

type SeedPlan = { referenceData: boolean } & (
  | { accounts: 'initial'; email: string; password: string }
  | { accounts: 'development' | 'none' }
);

/**
 * Anywhere but localhost, the seed creates the first account and nothing else, and refuses to run
 * without a matching --confirm=user@host and both credentials, so the development accounts stay on localhost.
 */
export function planSeed(
  databaseUrl: string,
  env: Record<string, string | undefined>,
  confirm?: string,
): SeedPlan {
  const email = env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.INITIAL_ADMIN_PASSWORD?.trim();
  const referenceData = isLocalDatabase(databaseUrl);
  if (!referenceData) assertConfirmed(databaseUrl, confirm);

  if (email && password) {
    if (password.length < 12) {
      throw new Error('INITIAL_ADMIN_PASSWORD must be at least 12 characters.');
    }
    return { accounts: 'initial', email, password, referenceData };
  }
  if (!referenceData) {
    throw new Error(
      'Set both INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD to seed a database that is not on localhost.',
    );
  }
  const isProduction = env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production';
  return { accounts: isProduction ? 'none' : 'development', referenceData };
}

export async function runSeed(plan: SeedPlan, log: (message: string) => void = console.log) {
  const db = getPostgresDb();

  // 1. Seed default roles & sync all ADMIN_MENUS permissions
  const syncedRoles = await listRoles();
  const roleBySlug = new Map(syncedRoles.map((r) => [r.slug, r.id]));
  log(`Roles synced: ${syncedRoles.map((r) => r.slug).join(', ')}`);

  // 2. Seed Command Center accounts, only while the users table is empty
  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUsers.length > 0) {
    log('Users table already populated; skipping user seed.');
  } else if (plan.accounts === 'initial') {
    await db
      .insert(users)
      .values({
        email: plan.email,
        displayName: 'Colony Super Admin',
        role: 'admin',
        roleId: roleBySlug.get('superadmin') ?? null,
        passwordHash: hashPassword(plan.password),
        mfaEnabled: false,
      })
      .onConflictDoNothing();
    log('Seeded the initial superadmin account.');
  } else if (plan.accounts === 'none') {
    log(
      'Production environment detected with empty users table. Skipping default .local dev accounts; set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD (min 12 chars) to bootstrap a superadmin.',
    );
  } else {
    await db
      .insert(users)
      .values([
        {
          email: 'admin@colonyhub.local',
          displayName: 'Colony Super Admin',
          role: 'admin',
          roleId: roleBySlug.get('superadmin') ?? null,
          passwordHash: hashPassword('colonyhub-admin-dev'),
          mfaEnabled: false,
        },
        {
          email: 'reviewer@colonyhub.local',
          displayName: 'Colony Reviewer',
          role: 'reviewer',
          roleId: roleBySlug.get('reviewer') ?? null,
          passwordHash: hashPassword('colonyhub-reviewer-dev'),
          mfaEnabled: false,
        },
        {
          email: 'editor@colonyhub.local',
          displayName: 'Colony Editor',
          role: 'editor',
          roleId: roleBySlug.get('editor') ?? null,
          passwordHash: hashPassword('colonyhub-editor-dev'),
          mfaEnabled: false,
        },
      ])
      .onConflictDoNothing();
    log('Seeded local development accounts (admin, reviewer, editor).');
  }

  if (!plan.referenceData) return;

  // 3. Seed default author (idempotent)
  const existingAuthors = await db.select({ id: authors.id }).from(authors).limit(1);
  if (existingAuthors.length === 0) {
    await db.insert(authors).values({
      displayName: 'colonyhub Editorial',
      role: 'Editorial Team',
      bio: 'Integrated digital strategy, design, engineering, and growth team at colonyhub.',
      consentApproved: true,
    });
    log('Seeded default author (colonyhub Editorial).');
  } else {
    log('Authors table already populated; skipping author seed.');
  }

  // 4. Seed 5 official Insight categories (idempotent)
  for (let i = 0; i < INSIGHT_CATEGORIES.length; i++) {
    const cat = INSIGHT_CATEGORIES[i]!;
    await db
      .insert(categories)
      .values({
        slug: cat.slug,
        nameEn: cat.name.en,
        nameId: cat.name.id,
        sortOrder: i + 1,
      })
      .onConflictDoNothing();
  }
  log(`Synced ${INSIGHT_CATEGORIES.length} Insight categories.`);

  // 5. Seed default tracking settings row (idempotent)
  await db
    .insert(siteSettings)
    .values({
      key: 'tracking',
      valueJson: {
        enabled: false,
        ga4MeasurementId: '',
        gtmContainerId: '',
        metaPixelId: '',
      },
      updatedBy: 'seed',
    })
    .onConflictDoNothing();
  log('Synced default tracking settings row.');
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL ?? '';
  if (!hasDatabaseUrl()) {
    console.error('DATABASE_URL is not set. Load .env.local before running db:seed.');
    process.exit(1);
  }
  try {
    const { values } = parseArgs({ options: { confirm: { type: 'string' } } });
    await runSeed(planSeed(databaseUrl, process.env, values.confirm));
    process.exit(0);
  } catch (error) {
    console.error(`Seed failed: ${redactSecrets((error as Error).message, databaseUrl)}`);
    process.exit(1);
  }
}

if (isMainModule(import.meta.url)) void main();
