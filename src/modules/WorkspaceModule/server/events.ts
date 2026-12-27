import { fetchOpenCode } from "./connection";
import { sse } from "./terminal";

const encode = new TextEncoder();

/** Only invalidation notices leave the server; the detail route filters each session. */
export async function events(signal: AbortSignal) {
  const upstream = new AbortController();
  const stop = () => upstream.abort();
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  const response = await fetchOpenCode(
    "/global/event",
    undefined,
    "GET",
    undefined,
    upstream.signal,
  );
  if (!response.ok || !response.body) {
    stop();
    throw new Error("Event stream unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  return sse(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          for (;;) {
            const line = pending.indexOf("\n");
            if (line >= 0) {
              const value = pending.slice(0, line);
              pending = pending.slice(line + 1);
              if (!value.startsWith("data:")) continue;
              try {
                const event = JSON.parse(value.slice(5));
                const kind = String(event.payload?.type ?? event.type ?? "");
                if (
                  /^(session|message|permission|question|todo|project)\./.test(
                    kind,
                  )
                ) {
                  controller.enqueue(
                    encode.encode("event: change\ndata: {}\n\n"),
                  );
                  return;
                }
                if (/^server\./.test(kind)) {
                  controller.enqueue(encode.encode(": heartbeat\n\n"));
                  return;
                }
              } catch {
                /* malformed upstream notification */
              }
              continue;
            }
            const { value, done } = await reader.read();
            if (done) {
              controller.close();
              stop();
              return;
            }
            pending += decoder.decode(value, { stream: true });
            if (pending.length > 2_000_000) pending = "";
          }
        } catch {
          controller.close();
          stop();
        }
      },
      cancel() {
        stop();
        signal.removeEventListener("abort", stop);
        void reader.cancel().catch(() => {});
      },
    }),
  );
}
