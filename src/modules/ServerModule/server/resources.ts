import type { Snapshot } from "../contracts";
import { readFile, readdir, statfs } from "node:fs/promises";
import { loadavg, uptime } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { cached } from "../../CoreModule/server/cache";
import { metrics } from "../../CoreModule/server/metrics";

export function cpuCounters(stat: string) {
  // Guest time is already included in user and nice time.
  const values = stat
    .split("\n", 1)[0]
    .trim()
    .split(/\s+/)
    .slice(1, 9)
    .map(Number);
  return {
    total: values.reduce((sum, n) => sum + n, 0),
    idle: values[3] + values[4],
    cores: stat.match(/^cpu\d+ /gm)?.length ?? 0,
  };
}

export function taskCounters(line: string) {
  // comm may contain spaces and closing parentheses. Field 3 is the state.
  const end = line.lastIndexOf(")");
  const fields = line.slice(end + 2).split(" ");
  return {
    name: line.slice(line.indexOf("(") + 1, end),
    ticks: Number(fields[11]) + Number(fields[12]),
    start: fields[19],
  };
}

async function sample(withMemory: boolean) {
  const processes = new Map<
    number,
    ReturnType<typeof taskCounters> & { rss: number }
  >();
  const cpu = cpuCounters(await readFile("/proc/stat", "utf8"));
  const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
  for (let i = 0; i < pids.length; i += 32) {
    await Promise.all(
      pids.slice(i, i + 32).map(async (pid) => {
        try {
          const task = taskCounters(
            await readFile(`/proc/${pid}/stat`, "utf8"),
          );
          let rss = 0;
          if (withMemory) {
            const status = await readFile(`/proc/${pid}/status`, "utf8");
            rss = Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0) * 1024;
          }
          processes.set(Number(pid), { ...task, rss });
        } catch {
          // A process can exit between listing /proc and reading its counters.
        }
      }),
    );
  }
  return { cpu, processes };
}

async function resources() {
  const before = await sample(false);
  await delay(750);
  const [after, memory, disk] = await Promise.all([
    sample(true),
    readFile("/proc/meminfo", "utf8"),
    statfs("/").catch(() => null),
  ]);
  const elapsed = after.cpu.total - before.cpu.total;
  if (elapsed <= 0 || !after.cpu.cores) throw new Error("Chybí hodnoty CPU.");
  const busy = elapsed - (after.cpu.idle - before.cpu.idle);
  const fraction = (ticks: number) => Math.min(1, Math.max(0, ticks / elapsed));
  const bytes = (key: string) => {
    const value = new RegExp("^" + key + ":\\s+(\\d+)", "m").exec(memory);
    if (!value) throw new Error("Chybí údaje o paměti.");
    return Number(value[1]) * 1024;
  };
  const ram = bytes("MemTotal");
  const swap = bytes("SwapTotal");
  const tasks = Array.from(after.processes, ([pid, task]) => {
    const old = before.processes.get(pid);
    const cpu =
      old && old.start === task.start ? fraction(task.ticks - old.ticks) : null;
    return { pid, name: task.name, rss: task.rss, cpu };
  }).filter((task) => task.rss || task.cpu);
  const byRam = tasks.sort((a, b) => b.rss - a.rss).slice(0, 10);
  const byCpu = tasks
    .sort((a, b) => (b.cpu ?? -1) - (a.cpu ?? -1))
    .slice(0, 10);
  // Only expose system service names. Command-line arguments may contain secrets.
  const services = new Map<number, string>();
  await Promise.all(
    [...new Set([...byCpu, ...byRam])].map(async ({ pid }) => {
      const group = await readFile(`/proc/${pid}/cgroup`, "utf8").catch(
        () => "",
      );
      const service =
        /^\d+:[^:]*:\/system\.slice\/([\w.-]+)\.service(?:\/|$)/m.exec(
          group,
        )?.[1];
      if (service) services.set(pid, service);
    }),
  );
  const withService = (task: (typeof tasks)[number]) => ({
    ...task,
    service: services.get(task.pid),
  });
  return {
    cores: after.cpu.cores,
    cpu: fraction(busy),
    ram,
    available: bytes("MemAvailable"),
    swap,
    swapFree: bytes("SwapFree"),
    disk: disk && {
      total: disk.blocks * disk.bsize,
      free: disk.bfree * disk.bsize,
    },
    byCpu: byCpu.map(withService),
    byRam: byRam.map(withService),
    count: after.processes.size,
    load: loadavg(),
    uptime: uptime(),
  };
}

export const snapshot = cached<Snapshot>(
  async () => ({
    host: await resources().catch(() => null),
    time: Date.now(),
    app: metrics(),
  }),
  4000,
);
