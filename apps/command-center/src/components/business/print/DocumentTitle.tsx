'use client';

import { useLayoutEffect } from 'react';

/**
 * Browsers name the PDF after the title of the page. A business page cannot make one from its data:
 * `generateMetadata` would run without the check of `businessPage`. Next also puts the fixed title of the
 * page back when it takes over the page, some time after this has run, so this one is kept until the
 * document is gone. A `<title>` in the content would come second and be ignored.
 */
export function DocumentTitle({ title }: { title: string }) {
  // Not useEffect: its cleanup can come after the title of the next page.
  useLayoutEffect(() => {
    const keep = () => {
      if (document.title !== title) document.title = title;
    };
    keep();
    const observer = new MutationObserver(keep);
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [title]);
  return null;
}
