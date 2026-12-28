import { element } from "./api";
import { toast } from "../../UIModule/providers/notifications";
export function connection(ok: boolean) {
  const badge = element("connection-status");
  if (!badge) return;
  if (ok && badge.dataset.connected === "false")
    toast.success("Spojení obnoveno.", { id: "workspace" });
  badge.dataset.connected = String(ok);
  badge.textContent = ok ? "Codex připojeno" : "Codex nedostupné";
  badge.className = "badge " + (ok ? "badge-success" : "badge-error");
}
