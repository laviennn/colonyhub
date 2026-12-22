'use client';

import { createContext, useContext, type ReactNode } from 'react';

const BusinessSuiteContext = createContext(false);

/** Hands the release switch, which only the server can read, to client components. */
export function BusinessSuiteProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <BusinessSuiteContext value={enabled}>{children}</BusinessSuiteContext>;
}

export function useBusinessSuite(): boolean {
  return useContext(BusinessSuiteContext);
}
