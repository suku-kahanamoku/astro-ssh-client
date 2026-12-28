import { trackStream } from "../../CoreModule/server/metrics";
import {
  timeouts,
  type WorkspaceEvent,
} from "../../../../shared/api/workspace";
import { updates } from "./codex";
import { sse } from "../../CoreModule/server/http";

const bytes = new TextEncoder();
export function events(
  signal: AbortSignal,
  sessionId: string | undefined,
  authorized: () => boolean,
) {
  let end = () => {};
  return sse(
    new ReadableStream<Uint8Array>(
      {
        start(controller) {
          const stop = trackStream();
          const emit = (data: string) => {
            if ((controller.desiredSize ?? 0) <= 0) {
              end();
              return;
            }
            controller.enqueue(bytes.encode(data));
          };
          const update = (event: WorkspaceEvent = { type: "sync" }) => {
            if (
              "sessionId" in event &&
              sessionId &&
              event.sessionId !== sessionId
            )
              return;
            if (event.type === "delta" && !sessionId) return;
            if (sessionId && event.type === "projects") return;
            emit("event: change\ndata: " + JSON.stringify(event) + "\n\n");
          };
          const heartbeat = setInterval(
            () => (!authorized() ? end() : emit(": ping\n\n")),
            timeouts.heartbeat,
          );
          heartbeat.unref();
          let closed = false;
          end = () => {
            if (closed) return;
            closed = true;
            stop();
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
