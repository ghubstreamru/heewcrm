import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface ExtensionWidgetInfo {
  id: string;
  extensionId: string;
  extensionName?: string;
  title: string;
  target?: string;
  targetObject?: string | null;
  icon?: string;
  minHeight?: number;
  frameUrl: string;
}

export interface ExtensionWidgetFrameProps {
  widget: ExtensionWidgetInfo;
  context?: {
    recordId?: string | number | null;
    objectCode?: string | null;
    [key: string]: unknown;
  };
  onRefresh?: () => void;
  onNavigate?: (route: string) => void;
  className?: string;
}

export function ExtensionWidgetFrame({
  widget,
  context = {},
  onRefresh,
  onNavigate,
  className,
}: ExtensionWidgetFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [height, setHeight] = useState<number>(widget.minHeight || 260);

  // Формируем URL фрейма с query-параметрами контекста
  const queryParams = new URLSearchParams();
  if (context.recordId) queryParams.set("recordId", String(context.recordId));
  if (context.objectCode) queryParams.set("objectCode", String(context.objectCode));
  const queryString = queryParams.toString();
  const frameSrc = queryString ? `${widget.frameUrl}?${queryString}` : widget.frameUrl;

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const data = event.data;
      if (!data || typeof data !== "object" || !data.type) return;

      // Проверяем, что сообщение пришло от нашего iframe
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) {
        return;
      }

      // Handshake: виджет готов к получению контекста
      if (data.type === "heew:widget:ready") {
        setLoaded(true);
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: "heew:widget:init",
            payload: {
              context,
            },
          },
          "*"
        );
      }

      // Автоматическое изменение высоты
      if (data.type === "heew:widget:resize" && typeof data.height === "number") {
        const nextHeight = Math.max(data.height + 8, widget.minHeight || 200);
        setHeight(nextHeight);
      }

      // Тост-уведомление из виджета
      if (data.type === "heew:widget:toast" && data.message) {
        const variant = data.variant || "info";
        if (variant === "success") {
          toast.success(String(data.message));
        } else if (variant === "error") {
          toast.error(String(data.message));
        } else {
          toast.info(String(data.message));
        }
      }

      // Вызов серверной функции расширения из моста
      if (data.type === "heew:widget:call_function" && data.functionName && data.requestId) {
        const extId = data.extensionId || widget.extensionId;
        fetch(`/api/extensions/${encodeURIComponent(extId)}/functions/${encodeURIComponent(data.functionName)}/invoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(data.payload || {}),
        })
          .then(async (res) => {
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(body.error || "Ошибка выполнения серверной функции");
            }
            iframeRef.current?.contentWindow?.postMessage(
              {
                type: "heew:widget:function_result",
                payload: {
                  requestId: data.requestId,
                  status: "success",
                  data: body.result,
                },
              },
              "*"
            );
          })
          .catch((err) => {
            iframeRef.current?.contentWindow?.postMessage(
              {
                type: "heew:widget:function_result",
                payload: {
                  requestId: data.requestId,
                  status: "failed",
                  error: err instanceof Error ? err.message : String(err),
                },
              },
              "*"
            );
          });
      }

      // Навигация
      if (data.type === "heew:widget:navigate" && data.route) {
        if (onNavigate) {
          onNavigate(String(data.route));
        }
      }

      // Запрос на обновление данных родительского экрана
      if (data.type === "heew:widget:refresh") {
        if (onRefresh) {
          onRefresh();
        }
      }
    }

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [context, onNavigate, onRefresh, widget.extensionId, widget.minHeight]);

  return (
    <div className={cn("relative w-full overflow-hidden rounded-lg", className)}>
      {!loaded && (
        <div className="flex min-h-[160px] items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span>Загрузка защищенного компонента расширения...</span>
        </div>
      )}
      <iframe
        ref={iframeRef}
        src={frameSrc}
        title={widget.title}
        sandbox="allow-scripts allow-forms"
        className={cn("w-full border-0 transition-opacity duration-200", !loaded && "h-0 opacity-0")}
        style={{ height: `${height}px` }}
        onLoad={() => {
          // Fallback если виджет не отправил ready
          setLoaded(true);
        }}
      />
    </div>
  );
}
