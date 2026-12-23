import type { ProjectView } from './types';

type ListName = 'deliverables' | 'milestones' | 'reviewPoints' | 'links' | 'cycles';
type Item<L extends ListName> = ProjectView[L]['items'][number];

const PATHS: Record<ListName, string> = {
  deliverables: 'deliverables',
  milestones: 'milestones',
  reviewPoints: 'review-points',
  links: 'links',
  cycles: 'cycles',
};

/** The address of a list of a project, or of one item in it. */
export const itemUrl = (projectId: string, list: ListName, id?: string) =>
  `/api/business/projects/${projectId}/${PATHS[list]}${id === undefined ? '' : `/${id}`}`;

/** What `useRecordForm` needs to add an item, or to change `item`. */
export function itemForm<L extends ListName, V>(
  projectId: string,
  list: L,
  item: Item<L> | undefined,
  valuesOf: (item: Item<L>) => V,
) {
  return {
    revision: item?.revision,
    url: itemUrl(projectId, list, item?.id),
    latest: {
      url: `/api/business/projects/${projectId}`,
      read: (project: ProjectView) => {
        const items: Item<L>[] = project[list].items;
        const latest = items.find(({ id }) => id === item?.id);
        return latest ? { values: valuesOf(latest), revision: latest.revision } : null;
      },
    },
  };
}
