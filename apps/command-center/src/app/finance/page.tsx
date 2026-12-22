import { AppShell } from '@/components/AppShell';
import { FileUpload } from '@/components/business/FileUpload';
import { ModulePlaceholder } from '@/components/business/ModulePlaceholder';
import { businessPage } from '@/lib/business-page';

export default businessPage({ menu: 'finance', action: 'view' }, async (_props, { user, can }) => (
  <AppShell user={user}>
    <ModulePlaceholder menu="finance" phase={5}>
      {/* For trying uploads from a phone. Phase 5 removes it. */}
      {can('finance', 'create') ? (
        <section className="cc-card cc-upload-trial" aria-labelledby="uji-unggah">
          <h2 id="uji-unggah" className="cc-card-title">
            Uji unggah berkas
          </h2>
          <p className="cc-ss-muted">
            Hanya untuk mencoba unggahan, karena modul Finance baru dibangun di fase 5. Berkas uji tidak masuk ke
            catatan mana pun dan dihapus otomatis setelah 24 jam.
          </p>
          <FileUpload purpose="pengeluaran" label="Berkas uji" />
        </section>
      ) : null}
    </ModulePlaceholder>
  </AppShell>
));
