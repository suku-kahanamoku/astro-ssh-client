import { CircleAlert } from "lucide-react";
export function Notice({ error }: { error?: string }) {
  return error ? (
    <div className="alert alert-error" role="alert">
      <CircleAlert aria-hidden size={18} />
      <span>{error}</span>
    </div>
  ) : null;
}
