import Link from 'next/link';
import { PROJECT_STAGES, type ProjectStage } from '@colonyhub/content/business';
import { STAGE_LABELS } from '../projects/labels';

/** How many running projects are in each stage. */
export function ProjectPulse({ counts }: { counts: Record<ProjectStage, number> }) {
  return (
    <section className="cc-card cc-stack" aria-labelledby="project-pulse">
      <div className="cc-section-head">
        <h2 id="project-pulse" className="cc-card-title">
          Running projects
        </h2>
        <Link href="/projects" className="cc-text-link">
          Open project board
        </Link>
      </div>
      <dl className="cc-today-stages">
        {PROJECT_STAGES.map((stage) => (
          <div key={stage}>
            <dt>{STAGE_LABELS[stage]}</dt>
            <dd>{counts[stage]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
