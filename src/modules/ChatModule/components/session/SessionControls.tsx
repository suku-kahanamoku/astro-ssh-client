import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Trash2 } from "lucide-react";
import { sessionPath } from "../../../../../shared/api/workspace";
import { api } from "../../../CoreModule/client/api";
import { errorText, toast } from "../../../UIModule/providers/notifications";

type Props = {
  id: string;
  project: string;
  title: string;
  description: string;
  refresh: () => void;
  closeMenu?: () => void;
};
export function SessionControls({
  id,
  project,
  title,
  description,
  refresh,
  closeMenu,
}: Props) {
  const label = useId();
  const [mode, setMode] = useState<"rename" | "delete">();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const rename = mode === "rename";
  const display = title || "Relace bez názvu";
  function open(action: "rename" | "delete") {
    closeMenu?.();
    setValue(title);
    setError("");
    setMode(action);
  }
  async function submit() {
    if (!mode || pending || (rename && !value.trim())) return;
    setPending(true);
    setError("");
    try {
      await api(
        sessionPath(id, project, mode),
        rename ? { title: value.trim() } : {},
      );
      if (!rename && closeMenu) {
        location.replace("/ai");
        return;
      }
      setMode(undefined);
      refresh();
      toast.success(
        rename ? "Název relace byl uložen." : "Relace byla smazána.",
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-label={
          closeMenu ? "Přejmenovat relaci" : "Přejmenovat relaci " + display
        }
        title="Přejmenovat relaci"
        onClick={() => open("rename")}
      >
        <Pencil size={17} aria-hidden />
        {closeMenu && "Přejmenovat relaci"}
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm text-error delete-session"
        aria-label={closeMenu ? "Smazat relaci" : "Smazat relaci " + display}
        title="Smazat relaci"
        onClick={() => open("delete")}
      >
        <Trash2 size={17} aria-hidden />
        {closeMenu ? (
          "Smazat relaci"
        ) : (
          <span className="delete-label">Smazat</span>
        )}
      </button>
      {mode &&
        createPortal(
          <dialog
            className="modal"
            aria-labelledby={label}
            ref={(dialog) => {
              if (dialog && !dialog.open) {
                dialog.showModal();
                dialog.querySelector("input")?.select();
              }
            }}
            onCancel={(e) => {
              if (pending) e.preventDefault();
            }}
            onClose={() => setMode(undefined)}
            onClick={(e) => e.stopPropagation()}
          >
            <form
              className="modal-box grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <h2 className="text-lg font-bold" id={label}>
                {rename ? "Přejmenovat relaci" : "Smazat relaci?"}
              </h2>
              {rename ? (
                <label>
                  Název relace
                  <input
                    className="input w-full"
                    required
                    maxLength={200}
                    value={value}
                    disabled={pending}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
              ) : (
                <p className="break-all">
                  „{display}“ · {description}.{" "}
                  {!id.startsWith("ses_") && "Smažou se i podřízené relace. "}
                  Smazání je nevratné.
                </p>
              )}
              {error && (
                <p role="alert" className="text-error">
                  {error}
                </p>
              )}
              <div className="modal-action">
                <button
                  className="btn"
                  type="button"
                  disabled={pending}
                  onClick={() => setMode(undefined)}
                >
                  Zrušit
                </button>
                <button
                  type="submit"
                  className={rename ? "btn btn-primary" : "btn btn-error"}
                  disabled={
                    pending ||
                    (rename && (!value.trim() || value.trim() === title))
                  }
                >
                  {rename ? "Uložit" : "Smazat"}
                </button>
              </div>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
