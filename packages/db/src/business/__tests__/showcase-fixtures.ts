import type { PortfolioInput } from '@colonyhub/content/business';
import {
  createPortfolioFromProject,
  createProject,
  getPostgresDb,
  projects,
  publishPortfolio,
  registerFile,
  requestPortfolioPermission,
  savePortfolio,
  submitReviewDecisions,
  type PortfolioRecord,
} from '../../index';
import { eq } from 'drizzle-orm';
import { done, op, useClientDatabase } from './client-fixtures';

export const srcOf = (fileId: string) => `https://gambar.test/${fileId}.jpg`;

export function useShowcaseDatabase() {
  const base = useClientDatabase();
  const { state, addClient } = base;

  async function addImage() {
    const file = { operationId: op(), store: 'public', originalName: 'karya.jpg', contentType: 'image/jpeg', byteSize: 9, sha256: 'x' } as const;
    const { id } = await done(registerFile(file, state.actor));
    return { fileId: id, width: 1600, height: 900, alt: { en: 'The new site', id: 'Situs yang baru' } };
  }
  const text = (title: string) => ({
    title,
    summary: 'Ringkas',
    challenge: 'Tantangan',
    approach: 'Pendekatan',
    execution: 'Pelaksanaan',
    outcomes: [{ text: 'Pengunjung naik', source: 'GA4, Januari 2027' }],
  });
  const input = (work: PortfolioRecord, overrides: Partial<PortfolioInput> = {}): PortfolioInput => ({
    slug: work.slug,
    clientName: work.clientName,
    year: 2027,
    serviceSlugs: ['creative'],
    heroImage: null,
    gallery: [],
    body: { en: text('A new site'), id: text('Situs baru') },
    permissionNote: null,
    ...overrides,
  });
  const save = (work: PortfolioRecord, change: PortfolioInput) => {
    const files = [change.heroImage, ...change.gallery].flatMap((image) => (image?.fileId ? [image.fileId] : []));
    const sources = Object.fromEntries(files.map((id) => [id, srcOf(id)]));
    return savePortfolio(work.id, change, work.revision, state.actor, op(), { sources });
  };
  const workNow = async (id: string) => (await getPostgresDb().select().from(projects).where(eq(projects.id, id)))[0]!;
  const addProject = async (clientId?: string) =>
    done(
      createProject(
        { clientId: clientId ?? (await addClient()).id, name: 'Website', model: 'seed', units: ['creative'], startOn: '2027-01-08' },
        state.actor,
        op(),
      ),
    );
  /** A page with everything filled in, and what was sent to get there. */
  async function addReady(clientId?: string) {
    const project = await addProject(clientId);
    const work = await done(createPortfolioFromProject(project.id, state.actor, op()));
    const complete = input(work, { heroImage: await addImage() });
    return { project, work: await done(save(work, complete)), complete };
  }
  const ask = async (id: string) =>
    (await done(requestPortfolioPermission(id, (await workNow(id)).revision, state.actor, op()))).rawToken!;
  const permit = (rawToken: string, showClientName = true) =>
    submitReviewDecisions({
      rawToken,
      name: 'Budi Contoh',
      decisions: [{ itemRef: 'utama', decision: 'setuju', note: null, payload: { showClientName } }],
    });
  const publish = async (id: string) => publishPortfolio(id, (await workNow(id)).revision, state.actor, op());
  async function addPublished({ showClientName = true, clientId }: { showClientName?: boolean; clientId?: string } = {}) {
    const ready = await addReady(clientId);
    const rawToken = await ask(ready.work.id);
    await permit(rawToken, showClientName);
    await done(publish(ready.work.id));
    return { ...ready, rawToken, work: await workNow(ready.work.id) };
  }
  return { ...base, addImage, text, input, save, workNow, addProject, addReady, ask, permit, publish, addPublished };
}
