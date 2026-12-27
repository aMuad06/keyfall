/**
 * window.__keyfall, the handle test scripts drive the app with: always in dev builds, and in a
 * packaged build only when launched with KEYFALL_TEST=1 (integration and E2E tests).
 */
export const TEST_HOOKS = import.meta.env.DEV || !!(typeof window !== 'undefined' && window.keyfall?.testMode)
