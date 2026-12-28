import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "../../CoreModule/client/api";
import { queries } from "../../CoreModule/queries/client";
import { Notice } from "../../UIModule/components/Notice";
import type { Snapshot, LoginPage } from "../contracts";
import "./server.css";

const format = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 1 });
const number = (n: number) => format.format(n);
const mb = (bytes: number) => number(bytes / 1e6) + " MB";
const percent = (fraction: number) => number(100 * fraction) + " %";
const clock = (time: number) => new Date(time).toLocaleTimeString("cs-CZ");
const date = (time: number) =>
  new Date(time).toLocaleString("cs-CZ", {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function duration(seconds: number) {
  return [
    Math.floor(seconds / 86400) + " d",
    (Math.floor(seconds / 3600) % 24) + " h",
    (Math.floor(seconds / 60) % 60) + " min",
  ].join(" ");
}

function Table({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <div className="table-shell">
      <table className="table workspace-table" aria-label={title}>
        <thead>
          <tr>
            {headers.map((name) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={headers[j]} data-label={headers[j]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Resources({ host }: { host: NonNullable<Snapshot["host"]> }) {
  const [sort, setSort] = useState<"byCpu" | "byRam">("byCpu");
  const resource = (name: string, total: number, free: number, unit = mb) => {
    const used = total - free;
    const ratio = total ? used / total : 0;
    return [
      name,
      total ? (
        <span className="server-gauge">
          <progress
            className={`progress ${ratio >= 0.9 ? "progress-accent" : "progress-primary"}`}
            value={ratio}
            max={1}
          />
          {percent(ratio)}
        </span>
      ) : (
        "Vypnuto"
      ),
      unit(used),
      unit(free),
      unit(total),
    ];
  };
  return (
    <>
      <section className="workspace-card">
        <div className="panel-heading">
          <h2>Vytížení serveru</h2>
          <span>
            Běží {duration(host.uptime)} · {number(host.count)} procesů
          </span>
        </div>
        <Table
          title="Vytížení serveru"
          headers={["Zdroj", "Vytížení", "Využito", "Volné", "Celkem"]}
          rows={[
            resource(
              "Procesor",
              host.cores,
              host.cores * (1 - host.cpu),
              (value) => number(value) + " CPU",
            ),
            resource("Operační paměť", host.ram, host.available),
            resource("Swap", host.swap, host.swapFree),
            host.disk
              ? resource("Disk /", host.disk.total, host.disk.free)
              : ["Disk /", "Nedostupné", "—", "—", "—"],
          ]}
        />
        <p className="server-note">
          Průměrná zátěž za 1, 5 a 15 minut je{" "}
          {host.load.map((n) => number(n)).join(" / ")}. Volná RAM zahrnuje i
          dostupnou mezipaměť.
        </p>
      </section>
      <section className="workspace-card">
        <div className="panel-heading">
          <h2>Nejnáročnější procesy</h2>
          <div className="join" role="group" aria-label="Řadit procesy podle">
            {(["byCpu", "byRam"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`join-item btn btn-sm ${key === sort ? "btn-primary" : ""}`}
                aria-pressed={key === sort}
                onClick={() => setSort(key)}
              >
                {key === "byCpu" ? "CPU" : "RAM"}
              </button>
            ))}
          </div>
        </div>
        <Table
          title="Nejnáročnější procesy"
          headers={["Proces", "Služba", "PID", "CPU", "RAM", "Podíl RAM"]}
          rows={host[sort].map((task) => [
            task.name,
            task.service ?? "—",
            task.pid,
            task.cpu === null ? "—" : percent(task.cpu),
            mb(task.rss),
            percent(task.rss / host.ram),
          ])}
        />
        <p className="server-note">
          CPU je podíl na výkonu všech jader během krátkého měření. RAM udává
          rezidentní paměť procesu (RSS).
        </p>
      </section>
    </>
  );
}

function Actions({ app }: { app: Snapshot["app"] }) {
  const rows = Object.entries(app.endpoints)
    .filter(([key]) => !key.includes("/workspace/server"))
    .sort(([, a], [, b]) => b.totalMs - a.totalMs)
    .slice(0, 10);
  return (
    <section className="workspace-card">
      <div className="panel-heading">
        <h2>Časově nejnáročnější akce konzole</h2>
        <span>Konzole běží {duration(app.uptimeSeconds)}</span>
      </div>
      {rows.length ? (
        <Table
          title="Akce konzole"
          headers={[
            "Akce API",
            "Celkový čas",
            "Požadavky",
            "Průměr",
            "Maximum",
            "Chyby",
          ]}
          rows={rows.map(([key, row]) => [
            key.replace("/api/workspace/", ""),
            number(row.totalMs) + " ms",
            number(row.requests),
            number(row.meanMs) + " ms",
            number(row.maxMs) + " ms",
            number(row.errors),
          ])}
        />
      ) : (
        <p>Zatím neproběhly žádné další akce.</p>
      )}
      <p className="server-note">
        Čas zahrnuje i čekání na odpověď. Konzole využívá {mb(app.memoryBytes)}{" "}
        RAM. Počet otevřených datových proudů je {app.streams}.
      </p>
    </section>
  );
}

function Logins() {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(input);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);
  const { data, error, isFetching } = useQuery(
    {
      queryKey: ["server-logins", search, filter, sort, page],
      queryFn: ({ signal }) =>
        api<LoginPage>(
          "server/logins?" +
            new URLSearchParams({
              q: search,
              filter,
              sort,
              page: String(page),
            }),
          undefined,
          signal,
        ),
      refetchInterval: 60_000,
      staleTime: 0,
    },
    queries,
  );
  return (
    <section className="workspace-card" aria-busy={isFetching}>
      <div className="panel-heading">
        <h2>Přihlášení za posledních 24 hodin</h2>
        <div className="workspace-form-actions server-filters">
          <input
            type="search"
            className="input input-sm"
            placeholder="Účet nebo IP adresa"
            aria-label="Hledat účet nebo IP adresu"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <select
            className="select select-sm"
            aria-label="Filtrovat přihlášení"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Všechny záznamy</option>
            <option value="web">Konzole</option>
            <option value="ssh">SSH</option>
            <option value="success">S úspěšným přihlášením</option>
            <option value="failure">S neúspěšným pokusem</option>
            <option value="ban">S událostí Fail2ban</option>
          </select>
          <select
            className="select select-sm"
            aria-label="Řadit přihlášení"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setPage(1);
            }}
          >
            <option value="recent">Od nejnovějších</option>
            <option value="attempts">Nejvíce pokusů</option>
          </select>
        </div>
      </div>
      {error && <Notice error="Historii přihlášení se nepodařilo načíst." />}
      {!data && !error && <p>Načítám přihlášení…</p>}
      {data && (
        <>
          <div className="server-summary">
            <span>
              Pokusy celkem{" "}
              <strong>{number(data.successes + data.failures)}</strong>
            </span>
            <span>
              Úspěšné <strong>{number(data.successes)}</strong>
            </span>
            <span>
              Neúspěšné <strong>{number(data.failures)}</strong>
            </span>
            <span>
              IP adresy <strong>{number(data.addresses)}</strong>
            </span>
          </div>
          {data.rows.length ? (
            <Table
              title="Historie přihlášení"
              headers={[
                "Účet",
                "IP adresa",
                "Přístup",
                "Pokusy",
                "Úspěšné",
                "Neúspěšné",
                "Poslední pokus",
                "Fail2ban pro IP",
              ]}
              rows={data.rows.map((row) => [
                row.account || "Neznámý",
                row.ip || "Neznámá",
                row.method === "ssh"
                  ? "SSH"
                  : row.method === "google"
                    ? "Google"
                    : "Heslo",
                number(row.successes + row.failures),
                row.successes ? (
                  <span className="badge badge-success badge-sm">
                    {number(row.successes)}
                  </span>
                ) : (
                  "0"
                ),
                row.failures ? (
                  <span className="badge badge-error badge-sm">
                    {number(row.failures)}
                  </span>
                ) : (
                  "0"
                ),
                row.successes || row.failures ? date(row.last) : "—",
                row.ban ? (
                  <span>
                    <span
                      className={`badge badge-sm ${row.ban.blocked ? "badge-warning" : "badge-neutral"}`}
                    >
                      {row.ban.blocked ? "Blokace" : "Odblokování"}
                    </span>
                    <small>{date(row.ban.time)}</small>
                  </span>
                ) : row.method === "ssh" ? (
                  "Bez záznamu"
                ) : (
                  "—"
                ),
              ])}
            />
          ) : (
            <p>Žádné odpovídající záznamy.</p>
          )}
          <div className="server-pages">
            <span>
              Počet skupin {number(data.total)} · Aktualizováno v{" "}
              {clock(data.time)}
            </span>
            {data.pages > 1 && (
              <div className="workspace-form-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={data.page <= 1}
                  onClick={() => setPage(data.page - 1)}
                >
                  Předchozí
                </button>
                <span>
                  {data.page} / {data.pages}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={data.page >= data.pages}
                  onClick={() => setPage(data.page + 1)}
                >
                  Další
                </button>
              </div>
            )}
          </div>
          <p className="server-note">
            Pokusy jsou seskupené podle účtu, IP a způsobu přihlášení. Konzole
            eviduje posledních 10 000 pokusů, které dorazily do aplikace.{" "}
            {data.sshLog &&
              "U SSH se počítají úspěšná a odmítnutá ověření. Fail2ban ukazuje poslední zaznamenanou akci pro danou IP u SSH."}
          </p>
          {data.sshLog === "unavailable" && <p>Záznamy SSH nejsou dostupné.</p>}
          {data.sshLog === "partial" && (
            <p>Historie SSH pokrývá jen část období.</p>
          )}
          {data.banLog === "unavailable" && (
            <p>Záznamy Fail2ban nejsou dostupné.</p>
          )}
          {data.banLog === "partial" && (
            <p>Historie Fail2ban pokrývá jen část období.</p>
          )}
        </>
      )}
    </section>
  );
}

export default function Server() {
  const { data, error, isFetching, refetch } = useQuery(
    {
      queryKey: ["server"],
      queryFn: ({ signal }) => api<Snapshot>("server", undefined, signal),
      refetchInterval: 15_000,
    },
    queries,
  );
  useEffect(() => {
    const badge = document.getElementById("connection-status");
    if (!badge || (!data && !error)) return;
    badge.textContent = error ? "Server nedostupný" : "Server dostupný";
    badge.className = "badge " + (error ? "badge-error" : "badge-success");
  }, [data, error]);
  return (
    <div className="server-view">
      <div className="panel-heading">
        <span>
          {data
            ? "Měření v " + clock(data.time) + " · Obnova po 15 s"
            : error
              ? "Měření nedostupné"
              : "Měřím vytížení serveru…"}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw size={15} aria-hidden />
          Obnovit měření
        </button>
      </div>
      {error && <Notice error="Aktuální měření se nepodařilo načíst." />}
      {data &&
        (data.host ? (
          <Resources host={data.host} />
        ) : (
          <Notice error="Systémové údaje Linuxu nejsou dostupné." />
        ))}
      <Logins />
      {data && <Actions app={data.app} />}
    </div>
  );
}
