import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getBusinessProfile, getClientName, getProposal, getSentVersion } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { letterheadOf } from '@/components/business/print/letterhead';
import { PrintStage } from '@/components/business/print/PrintStage';
import { ProposalPrint } from '@/components/business/proposals/ProposalPrint';
import { BusinessScreen } from '@/components/business/shared/BusinessScreen';
import { businessPage } from '@/lib/business-page';

/** The document has a title of its own, with its number. This one is for when there is no document. */
export const metadata: Metadata = { title: 'Cetak proposal | colonyhub' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ versi?: string | string[] }> };

/** A version as it was sent, never the draft. `?versi=1` is an older one. */
export default businessPage<Props>({ menu: 'proposals', action: 'view' }, async ({ params, searchParams }, { user }) => {
  const detail = await getProposal((await params).id);
  if (!detail) notFound();
  const { id, currentVersion, status, clientId } = detail.proposal;
  const back = `/proposals/${id}`;

  if (currentVersion === 0) {
    return (
      <AppShell user={user}>
        <BusinessScreen>
          <div className="cc-page-head">
            <h1>Belum ada yang bisa dicetak</h1>
          </div>
          <div className="cc-card cc-stack">
            <p>
              Proposal ini belum pernah dikirim. Yang dicetak selalu versi yang sudah dikirim, supaya isinya sama dengan
              yang dibaca klien.
            </p>
            <div className="cc-actions">
              <Link href={back} className="cc-btn cc-btn--navy">
                Kembali ke proposal
              </Link>
            </div>
          </div>
        </BusinessScreen>
      </AppShell>
    );
  }

  const { versi = String(currentVersion) } = await searchParams;
  if (typeof versi !== 'string' || !/^[1-9]\d{0,5}$/.test(versi)) notFound();
  const [sent, profile, clientName] = await Promise.all([
    getSentVersion(id, Number(versi)),
    getBusinessProfile(),
    getClientName(clientId),
  ]);
  if (!sent) notFound();
  const { versionNo, content } = sent.snapshot;
  const { letterhead, missing } = letterheadOf(profile, content.locale);
  // For an anonymized client the draft was replaced by what was sent last.
  const isBeingChanged = status === 'draft' && clientName !== null;

  return (
    <AppShell user={user}>
      <BusinessScreen>
        <PrintStage
          back={{ href: back, label: 'Kembali ke proposal' }}
          missing={missing}
          canFillProfile={user.isSuperAdmin}
          controls={
            detail.versions.length > 1 ? (
              <nav aria-label="Versi yang dicetak" className="pd-choices">
                {detail.versions.map((version) => (
                  <Link
                    key={version.versionNo}
                    href={version.versionNo === currentVersion ? `${back}/print` : `${back}/print?versi=${version.versionNo}`}
                    className="cc-pill"
                    aria-current={version.versionNo === versionNo ? 'page' : undefined}
                  >
                    Versi {version.versionNo}
                    {version.versionNo === currentVersion ? '' : ', sudah diganti'}
                  </Link>
                ))}
              </nav>
            ) : null
          }
          notices={
            isBeingChanged || status === 'dibatalkan' ? (
              <p className="cc-alert">
                {isBeingChanged
                  ? `Ada draft yang lebih baru dan belum dikirim. Yang tercetak di sini tetap versi ${versionNo}, seperti yang dikirim.`
                  : `Proposal ini sudah dibatalkan. Yang tercetak di sini adalah versi ${versionNo}, seperti yang dulu dikirim.`}
              </p>
            ) : null
          }
        >
          <ProposalPrint sent={sent} currentVersion={currentVersion} letterhead={letterhead} />
        </PrintStage>
      </BusinessScreen>
    </AppShell>
  );
});
