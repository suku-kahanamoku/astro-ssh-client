import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { WorkspaceError } from "../../CoreModule/contracts";
const cwd = resolve(".voice");
let rendering = false;
export async function voiceWorker(
  script: "synthesize.py" | "transcribe.py",
  input: string | Buffer,
  signal: AbortSignal,
) {
  // Allow only one model in the service's memory budget at a time.
  if (rendering)
    throw new WorkspaceError(429, "Hlas je právě používán. Zkus to za chvíli.");
  rendering = true;
  try {
    return await new Promise<Buffer>((accept, reject) => {
      const worker = execFile(
        "/usr/bin/python3",
        ["-B", "-s", resolve("scripts", script)],
        {
          cwd,
          encoding: "buffer",
          timeout: 20000,
          maxBuffer: 2_000_000,
          env: {
            PYTHONPATH: [resolve(cwd, "runtime"), resolve(cwd, "whisper")].join(
              ":",
            ),
            OPENBLAS_NUM_THREADS: "1",
            LANG: "C.UTF-8",
          },
        },
        (error, stdout) => (error ? reject(error) : accept(stdout)),
      );
      const cancel = () => worker.kill();
      worker.once("close", () => signal.removeEventListener("abort", cancel));
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel();
      worker.stdin?.on("error", () => {}).end(input);
    });
  } catch {
    throw new WorkspaceError(
      502,
      script === "transcribe.py"
        ? "Přepis řeči se nezdařil."
        : "AI hlas nemohl přečíst tento úsek. Zkus systémový hlas.",
    );
  } finally {
    rendering = false;
  }
}
