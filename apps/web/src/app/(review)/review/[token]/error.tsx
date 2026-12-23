'use client';

import { BothLanguages } from '@/components/review/BothLanguages';
import { UNAVAILABLE_COPY } from '@/components/review/unavailable-copy';

export default function ReviewError() {
  return (
    <BothLanguages copy={UNAVAILABLE_COPY}>
      <button type="button" className="btn btn--lime" onClick={() => location.reload()}>
        {UNAVAILABLE_COPY.en.retry} · <span lang="id">{UNAVAILABLE_COPY.id.retry}</span>
      </button>
    </BothLanguages>
  );
}
