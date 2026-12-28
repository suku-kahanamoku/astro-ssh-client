import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { api, element, showError } from "../../CoreModule/client/api";

export function mountTerminal(projectId: string) {
  const base = "terminal/" + encodeURIComponent(projectId) + "/";
  const screen = element("terminal-screen");
  const start = element<HTMLButtonElement>("terminal-start"),
    close = element<HTMLButtonElement>("terminal-close");
  const interrupt = element<HTMLButtonElement>("terminal-interrupt");
  const form = element<HTMLFormElement>("terminal-command-form"),
    cmd = element<HTMLInputElement>("terminal-command");
  const indicator = element("terminal-status");
  let term: Terminal | undefined,
    fit: FitAddon | undefined,
    stream: EventSource | undefined,
    id: string | undefined;
  let ready = false;
  let inputEpoch = 0;
  let inputs = Promise.resolve(),
    resize: number | undefined;
  const update = (text: string, ok = false) => {
    indicator.textContent = text;
    indicator.className = `badge ${ok ? "badge-success" : "badge-outline"}`;
  };
  function disconnected(label: string) {
    inputEpoch++;
    ready = false;
    close.disabled = true;
    interrupt.disabled = true;
    cmd.disabled = true;
    start.disabled = false;
    start.textContent = "Připojit terminál";
    update(label);
  }
  function input(input: string) {
    const current = id;
    const epoch = inputEpoch;
    if (!current || !ready) return;
    inputs = inputs
      .then(async () => {
        if (current === id && ready && epoch === inputEpoch)
          await api(base + "input", { id: current, input });
      })
      .catch((e) => {
        if (epoch !== inputEpoch) return;
        stream?.close();
        stream = undefined;
        disconnected("Vstup nebyl potvrzen");
        showError("workspace-error", e);
      });
  }
  function fitScreen() {
    if (!fit || !term || !id || !ready) {
      return;
    }
    fit.fit();
    clearTimeout(resize);
    resize = window.setTimeout(() => {
      if (term && id && ready)
        void api(base + "resize", {
          id,
          rows: term.rows,
          cols: term.cols,
        }).catch((e) => showError("workspace-error", e));
    }, 150);
  }
  start.disabled = false;
  start.addEventListener("click", async () => {
    start.disabled = true;
    showError("workspace-error");
    update("Připojuji…");
    try {
      const started = await api<{ id: string }>(base + "start", {});
      id = started.id;
      screen.hidden = false;
      form.hidden = false;
      cmd.disabled = true;
      if (!term) {
        term = new Terminal({
          convertEol: false,
          fontSize: 14,
          scrollback: 3000,
          screenReaderMode: true,
          theme: { background: "#152017", foreground: "#e6eee6" },
        });
        fit = new FitAddon();
        term.loadAddon(fit);
        term.open(screen);
        term.onData(input);
      }
      stream?.close();
      stream = new EventSource(
        "/api/workspace/" + base + "stream?id=" + encodeURIComponent(id),
      );
      const source = stream;
      source.addEventListener("ready", () => {
        if (stream !== source) return;
        ready = false;
        term?.reset();
      });
      let replayComplete = false;
      let pendingReplay = 0;
      const finishReplay = () => {
        if (stream !== source || !replayComplete || pendingReplay) return;
        ready = true;
        close.disabled = false;
        interrupt.disabled = false;
        cmd.disabled = false;
        update("Připojený", true);
        fitScreen();
        term?.focus();
      };
      source.addEventListener("replay", (e) => {
        if (stream !== source || !term) return;
        pendingReplay++;
        term.write(JSON.parse((e as MessageEvent).data), () => {
          pendingReplay--;
          finishReplay();
        });
      });
      source.addEventListener("replay-done", () => {
        replayComplete = true;
        finishReplay();
      });
      source.addEventListener("output", (e) => {
        if (stream === source)
          term?.write(JSON.parse((e as MessageEvent).data));
      });
      function lost() {
        if (stream !== source) return;
        source.close();
        stream = undefined;
        disconnected("Odpojený");
      }
      source.addEventListener("disconnect", lost);
      source.addEventListener("error", lost);
    } catch (e) {
      showError("workspace-error", e);
      disconnected("Nelze připojit");
    }
  });
  interrupt.addEventListener("click", () => {
    input("\u0003");
    term?.focus();
  });
  close.addEventListener("click", async () => {
    if (!id) return;
    close.disabled = true;
    showError("workspace-error");
    try {
      await api(base + "close", { id });
      stream?.close();
      stream = undefined;
      id = undefined;
      disconnected("Ukončený");
    } catch (e) {
      showError("workspace-error", e);
      if (ready) close.disabled = false;
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!ready || !cmd.value) return;
    input(cmd.value + "\r");
    cmd.value = "";
  });
  const observer = new ResizeObserver(fitScreen);
  observer.observe(screen);
  window.addEventListener(
    "pagehide",
    () => {
      observer.disconnect();
      clearTimeout(resize);
      stream?.close();
      term?.dispose();
    },
    { once: true },
  );
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
}
