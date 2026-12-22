/** The release switch of the business Command Center. Anything other than `1` keeps it off. */
export function isBusinessSuiteEnabled(): boolean {
  return process.env.BUSINESS_SUITE_ENABLED === '1';
}
