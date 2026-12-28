type Task = {
  pid: number;
  name: string;
  service?: string;
  rss: number;
  cpu: number | null;
};

export type Snapshot = {
  time: number;
  host: null | {
    cores: number;
    cpu: number;
    ram: number;
    available: number;
    swap: number;
    swapFree: number;
    disk: null | { total: number; free: number };
    byCpu: Task[];
    byRam: Task[];
    count: number;
    load: number[];
    uptime: number;
  };
  app: {
    uptimeSeconds: number;
    memoryBytes: number;
    streams: number;
    endpoints: Record<
      string,
      {
        requests: number;
        errors: number;
        totalMs: number;
        meanMs: number;
        maxMs: number;
      }
    >;
  };
};

type Coverage = "ok" | "partial" | "unavailable" | null;
export type LoginPage = {
  time: number;
  sshLog: Coverage;
  banLog: Coverage;
  page: number;
  pages: number;
  total: number;
  successes: number;
  failures: number;
  addresses: number;
  rows: {
    ip: string;
    account: string;
    method: string;
    successes: number;
    failures: number;
    last: number;
    ban?: { time: number; blocked: boolean };
  }[];
};
