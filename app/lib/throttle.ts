// Single server process. Bound expensive password checks even without a trusted client IP.
const buckets = new Map<string, number[]>();
export function limited(key: string) {
  const now = Date.now();
  const times = (buckets.get(key) || []).filter(t => now - t < 60000);
  if (times.length >= 30) return true;
  buckets.set(key, [...times, now]);
  return false;
}
