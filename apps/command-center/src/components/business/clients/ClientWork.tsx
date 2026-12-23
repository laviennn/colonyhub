import Link from 'next/link';
import type { ProjectCard } from '@colonyhub/content/business';
import type { ReportListItem } from '@colonyhub/db';
import { STAGE_LABELS } from '../projects/labels';
import { ProjectStatusBadge } from '../projects/parts';
import { ReportStatusBadge } from '../reports/ReportList';
import { EmptyState, formatDate, formatPeriod } from '../shared';

/** What is made for one client: its projects, its content and its reports. Null is what the reader may not see. */
export function ClientWork({
  clientId,
  projects,
  canSeeContent,
  reports,
}: {
  clientId: string;
  projects: Pick<ProjectCard, 'id' | 'name' | 'stage' | 'status' | 'dueOn'>[] | null;
  canSeeContent: boolean;
  reports: Pick<ReportListItem, 'id' | 'period' | 'projectName' | 'status'>[] | null;
}) {
  return (
    <>
      {projects ? (
        <section className="cc-card cc-stack" aria-labelledby="client-projects">
          <h2 id="client-projects" className="cc-card-title">
            Proyek
          </h2>
          {projects.length === 0 ? (
            <EmptyState>Belum ada proyek.</EmptyState>
          ) : (
            <ul className="cc-list">
              {projects.map((project) => (
                <li key={project.id} className="cc-list-row cc-client-row">
                  <div className="cc-list-main">
                    <Link href={`/projects/${project.id}`} className="cc-list-title cc-row-link">
                      {project.name}
                    </Link>
                    <p className="cc-list-meta">
                      <ProjectStatusBadge status={project.status} />
                      <span>Tahap: {STAGE_LABELS[project.stage]}</span>
                      {project.dueOn ? <span>Tenggat {formatDate(project.dueOn)}</span> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {canSeeContent ? (
        <section className="cc-card cc-section-head" aria-labelledby="client-content">
          <h2 id="client-content" className="cc-card-title">
            Konten
          </h2>
          <Link href={`/content-calendar?klien=${clientId}`} className="cc-btn cc-btn--ghost">
            Buka kalender konten
          </Link>
        </section>
      ) : null}
      {reports ? (
        <section className="cc-card cc-stack" aria-labelledby="client-reports">
          <h2 id="client-reports" className="cc-card-title">
            Laporan
          </h2>
          {reports.length === 0 ? (
            <EmptyState>Belum ada laporan.</EmptyState>
          ) : (
            <ul className="cc-list">
              {reports.map((report) => (
                <li key={report.id} className="cc-list-row cc-client-row">
                  <div className="cc-list-main">
                    <Link href={`/reports/${report.id}`} className="cc-list-title cc-row-link">
                      {formatPeriod(report.period)}, {report.projectName}
                    </Link>
                    <p className="cc-list-meta">
                      <ReportStatusBadge status={report.status} />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}
