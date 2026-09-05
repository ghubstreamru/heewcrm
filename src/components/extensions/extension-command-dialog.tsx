import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExtensionWidgetFrame, type ExtensionWidgetInfo } from "./extension-widget-frame";

export interface ExtensionWidgetModalState {
  isOpen: boolean;
  widget: ExtensionWidgetInfo | null;
  title: string;
  context?: Record<string, unknown>;
  size?: "md" | "lg" | "xl";
}

export function ExtensionCommandDialog({
  state,
  onClose,
  onRefresh,
}: {
  state: ExtensionWidgetModalState;
  onClose: () => void;
  onRefresh?: () => void;
}) {
  if (!state.isOpen || !state.widget) return null;

  const maxWidthClass =
    state.size === "xl"
      ? "max-w-4xl"
      : state.size === "lg"
        ? "max-w-2xl"
        : "max-w-lg";

  return (
    <Dialog open={state.isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={`${maxWidthClass} p-5`}>
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            {state.title || state.widget.title}
          </DialogTitle>
        </DialogHeader>
        <div className="mt-2 min-h-[220px]">
          <ExtensionWidgetFrame
            widget={state.widget}
            context={state.context}
            onRefresh={() => {
              if (onRefresh) onRefresh();
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
