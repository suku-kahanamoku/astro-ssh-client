import { toast } from "sonner";
export function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Požadavek se nepodařilo dokončit.";
}
export function notifyError(error: unknown, id?: string) {
  toast.error(errorText(error), { id, duration: 6500 });
}
export { toast };
