import { WorkspaceError } from "../contracts";

export function checkLocalRequest(request: Request) {
  const url = new URL(request.url);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    /^(cross-site|same-site)$/.test(
      request.headers.get("sec-fetch-site") ?? "",
    ) ||
    (request.headers.has("origin") &&
      request.headers.get("origin") !== url.origin) ||
    (!["GET", "HEAD"].includes(request.method) &&
      request.headers.get("origin") !== url.origin)
  )
    throw new WorkspaceError(
      403,
      "Aplikace přijímá jen požadavky ze svého místního rozhraní.",
    );
}

export async function readJson(
  request: Request,
): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new WorkspaceError(415, "Očekávám JSON.");
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError(400, "Chybí tělo požadavku.");
  const decoder = new TextDecoder();
  let size = 0,
    text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512_000)
        throw new WorkspaceError(413, "Požadavek je příliš dlouhý.");
      text += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value;
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError(400, "Neplatný požadavek.");
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export function apiError(error: unknown) {
  if (error instanceof WorkspaceError)
    return json({ error: error.message }, error.status);
  return json(
    {
      error: "Codex neodpovídá. Ověř připojení a zkus to znovu.",
    },
    502,
  );
}

export const sse = (body: ReadableStream<Uint8Array>) =>
  new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
