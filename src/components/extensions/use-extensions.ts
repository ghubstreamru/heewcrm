import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import type { ExtensionWidgetInfo } from "./extension-widget-frame";

export interface ExtensionCommandActionInfo {
  id: string;
  extensionId: string;
  extensionName?: string;
  title: string;
  name: string;
  icon?: string;
  target: "record" | "global";
  targetObject?: string | null;
  actionType: "server_function" | "open_widget" | "link";
  handler: {
    functionName?: string;
    widgetId?: string;
    modalTitle?: string;
    size?: "md" | "lg" | "xl";
    route?: string;
    url?: string;
  };
}

export function useExtensionWidgets(options: {
  target?: string;
  targetObject?: string | null;
}) {
  const [widgets, setWidgets] = useState<ExtensionWidgetInfo[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchWidgets = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (options.target) params.set("target", options.target);
      if (options.targetObject) params.set("targetObject", options.targetObject);
      const query = params.toString() ? `?${params.toString()}` : "";

      const res = await fetch(`/api/extensions/widgets${query}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Не удалось загрузить виджеты расширений");
      const data = await res.json();
      setWidgets(data.widgets || []);
    } catch {
      setWidgets([]);
    } finally {
      setLoading(false);
    }
  }, [options.target, options.targetObject]);

  useEffect(() => {
    fetchWidgets();
  }, [fetchWidgets]);

  return { widgets, loading, refetch: fetchWidgets };
}

export function useExtensionActions(options: {
  target?: string;
  targetObject?: string | null;
}) {
  const [actions, setActions] = useState<ExtensionCommandActionInfo[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchActions = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (options.target) params.set("target", options.target);
      if (options.targetObject) params.set("targetObject", options.targetObject);
      const query = params.toString() ? `?${params.toString()}` : "";

      const res = await fetch(`/api/extensions/actions${query}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Не удалось загрузить действия расширений");
      const data = await res.json();
      setActions(data.actions || []);
    } catch {
      setActions([]);
    } finally {
      setLoading(false);
    }
  }, [options.target, options.targetObject]);

  useEffect(() => {
    fetchActions();
  }, [fetchActions]);

  const executeAction = useCallback(async (
    action: ExtensionCommandActionInfo,
    targetRecordId?: string | number | null,
    context: Record<string, unknown> = {}
  ) => {
    try {
      const res = await fetch(
        `/api/extensions/${encodeURIComponent(action.extensionId)}/actions/${encodeURIComponent(action.id)}/execute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ targetRecordId, context }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка выполнения действия");
      }

      if (action.actionType === "server_function") {
        toast.success(`Действие "${action.title}" выполнено`);
      }

      return data;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось выполнить действие");
      throw err;
    }
  }, []);

  return { actions, loading, executeAction, refetch: fetchActions };
}
