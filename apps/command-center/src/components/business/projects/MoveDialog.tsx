'use client';

import { PROJECT_STAGES, type ProjectStage } from '@colonyhub/content/business';
import { SidePanel } from '../shared';
import { STAGE_LABELS } from './labels';

/** One tap or key press moves the project. Any stage can follow any other. */
export function MoveDialog({
  project,
  onClose,
  onMove,
}: {
  project: { name: string; stage: ProjectStage } | null;
  onClose: () => void;
  onMove: (stage: ProjectStage) => void;
}) {
  const others = PROJECT_STAGES.filter((stage) => stage !== project?.stage);
  const next = PROJECT_STAGES[PROJECT_STAGES.findIndex((stage) => stage === project?.stage) + 1] ?? others[0];
  return (
    <SidePanel open={project !== null} onClose={onClose} title={`Pindahkan ${project?.name ?? 'proyek'}`} variant="dialog">
      {project ? (
        <div className="cc-stack">
          <p>Sekarang di {STAGE_LABELS[project.stage]}. Pindahkan ke:</p>
          <div className="cc-stack cc-stack--tight">
            {others.map((stage) => (
              <button
                key={stage}
                type="button"
                className={`cc-btn ${stage === next ? 'cc-btn--navy' : 'cc-btn--ghost'}`}
                data-autofocus={stage === next || undefined}
                onClick={() => onMove(stage)}
              >
                {STAGE_LABELS[stage]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </SidePanel>
  );
}
