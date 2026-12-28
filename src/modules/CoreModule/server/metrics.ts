type Counter = {
  requests: number;
  errors: number;
  milliseconds: number;
  maxMs: number;
};
const counters = new Map<string, Counter>();
let streams = 0;
export function trackStream() {
  streams++;
  return () => {
    streams--;
  };
}
export function recordRequest(name: string, status: number, start: number) {
  const elapsed = Math.round(performance.now() - start);
  const row = counters.get(name) ?? {
    requests: 0,
    errors: 0,
    milliseconds: 0,
    maxMs: 0,
  };
  row.requests++;
  row.errors += Number(status >= 400);
  row.milliseconds += elapsed;
  row.maxMs = Math.max(row.maxMs, elapsed);
  counters.set(name, row);
}
export function metrics() {
  return {
    uptimeSeconds: Math.floor(process.uptime()),
    memoryBytes: process.memoryUsage().rss,
    streams,
    endpoints: Object.fromEntries(
      [...counters].map(([key, row]) => [
        key,
        {
          requests: row.requests,
          errors: row.errors,
          totalMs: row.milliseconds,
          maxMs: row.maxMs,
          meanMs: Math.round(row.milliseconds / row.requests),
        },
      ]),
    ),
  };
}
