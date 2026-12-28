import { updates } from "./codex";
import { sse } from "../../CoreModule/server/http";

const bytes = new TextEncoder();
export function events(signal: AbortSignal) {
  let end = () => {};
  return sse(
    new ReadableStream<Uint8Array>(
      {
        start(controller) {
          const emit = (data: string) => {
            if ((controller.desiredSize ?? 0) <= 0) {
              end();
              return;
            }
            controller.enqueue(bytes.encode(data));
          };
          const update = () => emit("event: change\ndata: {}\n\n");
          const heartbeat = setInterval(() => emit(": ping\n\n"), 12000);
          heartbeat.unref();
          let closed = false;
          end = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            updates.off("change", update);
            signal.removeEventListener("abort", end);
            try {
              controller.close();
            } catch {}
          };
          if (signal.aborted) return end();
          updates.on("change", update);
          signal.addEventListener("abort", end, { once: true });
          emit(": ready\n\n");
        },
        cancel() {
          end();
        },
      },
      { highWaterMark: 64 },
    ),
  );
}
