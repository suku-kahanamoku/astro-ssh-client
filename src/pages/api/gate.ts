import type { APIRoute } from "astro";
import { session } from "../../modules/WorkspaceModule/server/sessions";

// Nginx calls this internal endpoint before forwarding any protected request.
export const GET: APIRoute = ({ cookies, request }) => {
  const verified = session(cookies, request)?.method === "google";
  return new Response(null, { status: verified ? 204 : 401 });
};
