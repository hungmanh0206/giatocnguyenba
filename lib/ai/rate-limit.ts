const WINDOW_MS = 60_000;
const MAX_REQUESTS = 12;
const windows = new Map<string, { count: number; resetAt: number }>();

/** One allowance for every AI endpoint, for each visitor address. */
export function withinAIRateLimit(request: Request, now = Date.now()) {
  const address =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (windows.size > 500) {
    for (const [key, value] of windows) if (value.resetAt <= now) windows.delete(key);
  }
  const existing = windows.get(address);
  if (!existing || existing.resetAt <= now) {
    windows.set(address, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (existing.count >= MAX_REQUESTS) return false;
  existing.count += 1;
  return true;
}
