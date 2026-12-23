'use client';

import { useState } from 'react';
import { UNIT_SLUGS, type PublishedScope } from '@colonyhub/content/business';
import { Choices, LOCALE_LABELS, optionsOf, RefusalAlert, SidePanel, UNIT_LABELS, usePanel, type Refusal } from '../shared';
import { readPublished } from './published';

type Props = {
  locale: string;
  onClose: () => void;
  onFill: (published: PublishedScope) => void;
};

/** Starts the scope with the standard texts of the site, for who wants them. */
export function FillFromUnitsDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <SidePanel open={open} onClose={props.onClose} title="Fill from colonyhub units" variant="dialog">
      <FillFromUnits {...props} />
    </SidePanel>
  );
}

function FillFromUnits({ locale, onClose, onFill }: Props) {
  const panel = usePanel();
  const [units, setUnits] = useState<string[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const fill = async () => {
    if (isBusy || units.length === 0) return;
    setIsBusy(true);
    const release = panel?.hold();
    const published = await readPublished(UNIT_SLUGS.filter((unit) => units.includes(unit)), locale);
    release?.();
    setIsBusy(false);
    if (!published.ok) return setRefusal(published);
    panel?.clean();
    onFill(published.value);
  };

  return (
    <div className="cc-form">
      <Choices
        legend="Units"
        options={optionsOf(UNIT_LABELS)}
        value={units}
        control={{ 'data-autofocus': true }}
        onChange={setUnits}
      />
      <p className="cc-ss-muted">
        Adds a heading with the standard work of each unit, and what it does not include, in{' '}
        {LOCALE_LABELS[locale as 'en' | 'id']}. What you wrote stays, and you can change everything afterwards.
      </p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-actions cc-form-actions">
        <button type="button" className="cc-btn cc-btn--navy" aria-disabled={isBusy || units.length === 0} onClick={fill}>
          {isBusy ? 'Adding…' : 'Add to scope'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={isBusy} onClick={() => (isBusy ? undefined : onClose())}>
          Cancel
        </button>
      </div>
    </div>
  );
}
