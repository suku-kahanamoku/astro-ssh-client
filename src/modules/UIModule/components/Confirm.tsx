import * as AlertDialog from "@radix-ui/react-alert-dialog";
import type { ReactNode } from "react";
export function Confirm({
  title,
  description,
  action,
  onConfirm,
  children,
}: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{children}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="workspace-overlay" />
        <AlertDialog.Content className="workspace-confirm">
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          <div className="workspace-form-actions">
            <AlertDialog.Cancel className="btn btn-ghost">
              Zrušit
            </AlertDialog.Cancel>
            <AlertDialog.Action className="btn btn-error" onClick={onConfirm}>
              {action}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
