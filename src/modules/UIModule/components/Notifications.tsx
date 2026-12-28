import { Toaster } from "sonner";
export default function Notifications() {
  return (
    <Toaster
      position="top-right"
      richColors
      closeButton
      visibleToasts={3}
      toastOptions={{ duration: 3500 }}
      containerAriaLabel="Oznámení"
    />
  );
}
