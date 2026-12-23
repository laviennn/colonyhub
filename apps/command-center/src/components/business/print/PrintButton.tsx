'use client';

import { useRef, useState } from 'react';

/** Long enough for a slow phone. After that the document is printed with the fonts that are there. */
const FONTS_MS = 3_000;

/** Opens the print window of the browser, which also saves as PDF. */
export function PrintButton() {
  const [isMissing, setIsMissing] = useState(false);
  const isWaiting = useRef(false);

  const print = async () => {
    // Browsers inside other apps often have no print window.
    if (typeof window.print !== 'function') return setIsMissing(true);
    if (isWaiting.current) return;
    if (document.fonts?.status === 'loading') {
      const page = window.location.href;
      isWaiting.current = true;
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, FONTS_MS))]);
      isWaiting.current = false;
      // By the address: another version of the document keeps this button.
      if (window.location.href !== page) return;
    }
    window.print();
  };

  return (
    <>
      <button type="button" className="cc-btn cc-btn--navy" onClick={print}>
        Cetak atau simpan PDF
      </button>
      <p role="status" className="pd-status">
        {isMissing
          ? 'Browser ini tidak bisa mencetak. Buka halaman ini di browser lain, misalnya Chrome atau Safari, lalu coba lagi.'
          : ''}
      </p>
    </>
  );
}
