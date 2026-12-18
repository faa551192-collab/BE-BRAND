/**
 * Headers for Playwright seed calls. Connection: close — the seed
 * blocks in execFileSync (link_demo_accounts) longer than uvicorn's
 * 5s keep-alive, so a pooled socket is dead by the next fetch
 * ("other side closed", reproduced Dec 18, 2026). Fresh socket per
 * seed call; the seed is small.
 */
export function seedHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  return { Connection: 'close', ...extra }
}
