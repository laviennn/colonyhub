'use client';

import { useState } from 'react';
import { randomUuid, type UnitSlug } from '@colonyhub/content/business';
import { RefusalAlert, SidePanel, usePanel, type Refusal } from '../shared';
import { packRows, rowsOf, type EditorValues } from './draft-form';
import { BasisFields, type Basis } from './parts';
import { readPublished } from './published';
import { changeUnits, describeUnitChange } from './units-change';

/** The fields of the editor that this dialog changes, all at once. */
export type BasisChange = Pick<EditorValues, 'model' | 'units' | 'locale' | 'scope' | 'exclusions'>;

type Props = {
  values: EditorValues;
  onClose: () => void;
  /** `messages` says in words what happened to the rows. */
  onApply: (change: BasisChange, messages: string[]) => void;
};

/** Changes model, units or language of a draft. Nothing is stored before the draft itself is saved. */
export function ChangeBasisDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <SidePanel open={open} onClose={props.onClose} title="Ubah model, unit, atau bahasa" variant="dialog">
      <ChangeBasis {...props} />
    </SidePanel>
  );
}

function ChangeBasis({ values, onClose, onApply }: Props) {
  const panel = usePanel();
  const { model, units, locale } = values;
  const [basis, setBasis] = useState<Basis>({ model, units, locale });
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const apply = async () => {
    if (isBusy) return;
    setIsBusy(true);
    const release = panel?.hold();
    const isTranslated = basis.locale !== locale;
    const [before, translated, after] = await Promise.all([
      readPublished(units, locale),
      isTranslated ? readPublished(units, basis.locale) : null,
      readPublished(basis.units, basis.locale),
    ]);
    release?.();
    setIsBusy(false);
    if (!before.ok) return setRefusal(before);
    if (translated && !translated.ok) return setRefusal(translated);
    if (!after.ok) return setRefusal(after);
    const change = changeUnits(
      { scope: rowsOf('scope', values.scope), exclusions: rowsOf('exclusions', values.exclusions) },
      {
        units: basis.units as UnitSlug[],
        before: before.value,
        translated: (translated ?? before).value,
        after: after.value,
        newId: randomUuid,
      },
    );
    panel?.clean();
    onApply(
      { ...basis, scope: packRows(change.scope), exclusions: packRows(change.exclusions) },
      describeUnitChange(change, { hasNewLanguage: isTranslated }),
    );
  };

  return (
    <div className="cc-form">
      <BasisFields value={basis} onChange={setBasis} autoFocus />
      <p className="cc-ss-muted">
        Cakupan bawaan disesuaikan dengan pilihan ini. Baris yang sudah Anda ubah atau tambah sendiri tetap ada.
      </p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-actions cc-form-actions">
        <button type="button" className="cc-btn cc-btn--navy" aria-disabled={isBusy} onClick={apply}>
          {isBusy ? 'Menyesuaikan…' : 'Terapkan'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={isBusy} onClick={() => (isBusy ? undefined : onClose())}>
          Batal
        </button>
      </div>
    </div>
  );
}
